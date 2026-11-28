import Foundation
import Vision

let arguments = CommandLine.arguments
guard arguments.count == 3 else { exit(2) }

do {
    let directory = URL(fileURLWithPath: arguments[1], isDirectory: true)
    let frames = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
        .filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    var captions: [String] = []
    for (index, frame) in frames.enumerated() {
        let text = try autoreleasepool {
            let recognition = VNRecognizeTextRequest()
            recognition.recognitionLevel = .accurate
            recognition.recognitionLanguages = ["en-US"]
            recognition.usesLanguageCorrection = true
            try VNImageRequestHandler(url: frame, options: [:]).perform([recognition])
            return (recognition.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY }
                .compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
        }
        captions.append(text)
        if (index + 1) % 20 == 0 { print("LINGUALOOP_OCR_PROGRESS=\((index + 1) * 100 / frames.count)%") }
    }
    try JSONEncoder().encode(captions).write(to: URL(fileURLWithPath: arguments[2]), options: .atomic)
} catch {
    fputs("\(error)\n", stderr)
    exit(1)
}
