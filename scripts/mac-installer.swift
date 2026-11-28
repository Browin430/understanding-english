import AppKit
import CryptoKit
import Foundation

struct Download: Decodable {
    let name: String
    let bytes: Int64
    let sha256: String
    let mirrors: [[URL]]
}

enum SetupError: LocalizedError {
    case invalidPackage, unavailable
    var errorDescription: String? {
        switch self {
        case .invalidPackage: return "安装包校验失败。请重试，或从发行页下载完整 DMG。"
        case .unavailable: return "下载失败。请检查网络，或从发行页下载完整 DMG。"
        }
    }
}

func run(_ tool: String, _ arguments: [String]) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: tool)
    process.arguments = arguments
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else { throw SetupError.unavailable }
}

func sha256(_ file: URL) throws -> String {
    let reader = try FileHandle(forReadingFrom: file)
    defer { try? reader.close() }
    var hash = SHA256()
    while let block = try reader.read(upToCount: 1024 * 1024), !block.isEmpty {
        hash.update(data: block)
    }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
}

func installImage(_ asset: Download, destination: URL, localParts: URL? = nil, status: @escaping (String) -> Void) throws -> URL {
    let fm = FileManager.default
    let final = destination.appendingPathComponent(asset.name)
    if (try? sha256(final)) == asset.sha256 { return final }
    let scratch = fm.temporaryDirectory.appendingPathComponent("LinguaLoop-\(UUID().uuidString)", isDirectory: true)
    try fm.createDirectory(at: scratch, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: scratch) }
    let output = scratch.appendingPathComponent(asset.name)
    for sources in asset.mirrors {
        do {
            guard fm.createFile(atPath: output.path, contents: nil) else { throw SetupError.unavailable }
            let handle = try FileHandle(forWritingTo: output)
            defer { try? handle.close() }
            try handle.truncate(atOffset: 0)
            for (index, url) in sources.enumerated() {
                status(sources.count == 1 ? "正在下载完整安装包…" : "正在下载第 \(index + 1) / \(sources.count) 个分卷…")
                let part = localParts?.appendingPathComponent(url.lastPathComponent) ?? scratch.appendingPathComponent("part")
                if localParts == nil {
                    try run("/usr/bin/curl", ["--fail", "--location", "--silent", "--show-error", "--proto", "=https", "--proto-redir", "=https",
                        "--retry", "2", "--connect-timeout", "20", "--max-time", "1200",
                        "--max-filesize", String(asset.bytes), "--output", part.path, url.absoluteString])
                }
                let reader = try FileHandle(forReadingFrom: part)
                do {
                    defer { try? reader.close() }
                    while let block = try reader.read(upToCount: 1024 * 1024), !block.isEmpty {
                        try handle.write(contentsOf: block)
                    }
                }
                if localParts == nil { try fm.removeItem(at: part) }
            }
            try handle.synchronize()
            status("正在校验安装包…")
            let size = try output.resourceValues(forKeys: [.fileSizeKey]).fileSize
            guard size.map(Int64.init) == asset.bytes, try sha256(output) == asset.sha256 else { throw SetupError.invalidPackage }
            if fm.fileExists(atPath: final.path) {
                _ = try fm.replaceItemAt(final, withItemAt: output)
            } else {
                try fm.moveItem(at: output, to: final)
            }
            return final
        } catch {
            try? fm.removeItem(at: output)
        }
    }
    throw SetupError.unavailable
}

final class Installer: NSObject, NSApplicationDelegate {
    let asset: Download
    var window: NSWindow!
    let state = NSTextField(labelWithString: "下载完成后，把「听懂口语」拖到 Applications。")
    let progress = NSProgressIndicator()
    let button = NSButton(title: "下载并打开安装包", target: nil, action: nil)
    var busy = false

    init(asset: Download) { self.asset = asset }

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 490, height: 198),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "听懂口语 · macOS 安装助手"
        window.isReleasedWhenClosed = false
        let bounds = window.contentView!
        let title = NSTextField(labelWithString: "安装听懂口语")
        title.font = .systemFont(ofSize: 24, weight: .semibold)
        title.frame = NSRect(x: 24, y: 144, width: 440, height: 34)
        state.frame = NSRect(x: 24, y: 108, width: 444, height: 20)
        progress.frame = NSRect(x: 24, y: 75, width: 442, height: 18)
        progress.isIndeterminate = true
        progress.isDisplayedWhenStopped = false
        button.frame = NSRect(x: 276, y: 20, width: 194, height: 34)
        button.bezelStyle = .rounded
        button.target = self
        button.action = #selector(begin)
        for item in [title, state, progress, button] as [NSView] { bounds.addSubview(item) }
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !busy }

    @objc func begin() {
        busy = true
        button.isEnabled = false
        progress.startAnimation(nil)
        DispatchQueue.global(qos: .userInitiated).async {
            let destination = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
            let result = Result {
                try installImage(self.asset, destination: destination) { note in
                    DispatchQueue.main.async { self.state.stringValue = note }
                }
            }
            DispatchQueue.main.async {
                self.busy = false
                self.button.isEnabled = true
                self.progress.stopAnimation(nil)
                switch result {
                case let .success(file):
                    self.state.stringValue = "已校验，正在打开安装映像。"
                    NSWorkspace.shared.open(file)
                    NSApp.terminate(nil)
                case let .failure(error):
                    self.state.stringValue = error.localizedDescription
                    self.window.makeKeyAndOrderFront(nil)
                }
            }
        }
    }
}

do {
    #if arch(arm64)
    let arch = "arm64"
    #else
    let arch = "x64"
    #endif
    let config = Bundle.main.url(forResource: "downloads", withExtension: "json")!
    let assets = try JSONDecoder().decode([String: Download].self, from: Data(contentsOf: config))
    guard let asset = assets[arch] else { throw SetupError.unavailable }
    if CommandLine.arguments.count >= 3 && CommandLine.arguments[1] == "--verify-only" {
        let directory = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        let localParts = CommandLine.arguments.count == 4 ? URL(fileURLWithPath: CommandLine.arguments[3], isDirectory: true) : nil
        let giteeOnly = Download(name: asset.name, bytes: asset.bytes, sha256: asset.sha256, mirrors: Array(asset.mirrors.prefix(1)))
        let result = try installImage(giteeOnly, destination: directory, localParts: localParts) { print($0) }
        print(result.path)
    } else {
        let app = NSApplication.shared
        let controller = Installer(asset: asset)
        app.setActivationPolicy(.regular)
        app.delegate = controller
        withExtendedLifetime(controller) { app.run() }
    }
} catch {
    fputs("\(error.localizedDescription)\n", stderr)
    exit(1)
}
