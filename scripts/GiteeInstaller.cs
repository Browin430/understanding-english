using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("Understand English Gitee Installer")]
[assembly: AssemblyProduct("Understand English")]
[assembly: AssemblyVersion("0.5.20.0")]
[assembly: AssemblyFileVersion("0.5.20.0")]

// Gitee caps each release attachment at 100 MB. The launcher downloads the
// pieces of the original installer and verifies the combined file before launch.
internal static class GiteeInstaller
{
    private const string BaseUrl = "https://gitee.com/browin430/understanding-english-windows/releases/download/v0.5.20/";
    private const string ExpectedHash = "b49061ec73c6850ce6e8194007110b39a9d2a6fbf8d4d1b9cf9bdfb953f5f36a";
    private const long TotalBytes = 593202054;
    private const long PartBytes = 90L * 1024 * 1024;
    private const int Parts = 7;
    private const string InstallerName = "Understand-English-Setup-0.5.20.exe";

    [STAThread]
    private static int Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        string work = Path.Combine(Path.GetTempPath(), "Understand-English-Setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);
        try
        {
            string installer = Path.Combine(work, InstallerName);
            if (args.Length > 0 && args[0] == "--verify-only")
            {
                BuildInstaller(installer, args.Length > 1 ? args[1] : null, delegate { }, CancellationToken.None);
                return 0;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var dialog = new InstallerDialog(installer)) Application.Run(dialog);
            return 0;
        }
        catch (Exception error)
        {
            if (args.Length > 0) Console.Error.WriteLine(error);
            return 1;
        }
        finally
        {
            try { Directory.Delete(work, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    private static void BuildInstaller(string installer, string localParts, Action<int, string> report, CancellationToken cancel)
    {
        using (var output = new FileStream(installer, FileMode.CreateNew, FileAccess.Write, FileShare.None))
        {
            for (int part = 1; part <= Parts; part++)
            {
                cancel.ThrowIfCancellationRequested();
                string filename = String.Format("Understand-English-v0.5.20-Part-{0:00}.zip", part);
                bool remote = String.IsNullOrEmpty(localParts);
                string archivePath = Path.Combine(remote ? Path.GetDirectoryName(installer) : localParts, filename);
                long size = Math.Min(PartBytes, TotalBytes - (part - 1) * PartBytes);
                if (remote) Download(filename, archivePath, part, size, report, cancel);
                using (var file = File.OpenRead(archivePath))
                using (var archive = new ZipArchive(file, ZipArchiveMode.Read))
                {
                    var payload = archive.GetEntry(String.Format("part-{0:00}.bin", part));
                    if (archive.Entries.Count != 1 || payload == null || payload.Length != size)
                        throw new IOException("安装分卷大小不正确，请重试。");
                    using (var input = payload.Open()) Copy(input, output, size, delegate { }, cancel);
                }
                if (remote) File.Delete(archivePath);
            }
        }

        report(98, "正在校验完整安装包…");
        cancel.ThrowIfCancellationRequested();
        using (var input = File.OpenRead(installer))
        using (var sha = SHA256.Create())
        {
            var hash = BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
            if (input.Length != TotalBytes || !String.Equals(hash, ExpectedHash, StringComparison.OrdinalIgnoreCase))
                throw new IOException("安装包校验失败，请重新下载。");
        }
        cancel.ThrowIfCancellationRequested();
        report(100, "安装包校验通过，正在打开…");
    }

    private static void Download(string name, string destination, int part, long size, Action<int, string> report, CancellationToken cancel)
    {
        for (int attempt = 1; ; attempt++)
        {
            cancel.ThrowIfCancellationRequested();
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(BaseUrl + name);
                request.UserAgent = "Understand-English-Gitee-Installer/0.5.20";
                request.Timeout = 30000;
                request.ReadWriteTimeout = 30000;
                using (cancel.Register(request.Abort))
                using (var response = request.GetResponse())
                using (var input = response.GetResponseStream())
                using (var output = File.Create(destination))
                {
                    Copy(input, output, size + 1000, count => {
                        var progress = (part - 1) * PartBytes + Math.Min(count, size);
                        report((int)(97 * progress / TotalBytes), String.Format("正在从 Gitee 下载 · {0} / {1} 个分卷", part, Parts));
                    }, cancel);
                }
                return;
            }
            catch (Exception error)
            {
                cancel.ThrowIfCancellationRequested();
                if (attempt >= 3 || !(error is WebException || error is IOException)) throw;
                if (cancel.WaitHandle.WaitOne(attempt * 700)) cancel.ThrowIfCancellationRequested();
            }
        }
    }

    private static void Copy(Stream input, Stream output, long limit, Action<long> progress, CancellationToken cancel)
    {
        var buffer = new byte[128 * 1024];
        long sum = 0;
        long last = -1024 * 1024;
        int count;
        while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            cancel.ThrowIfCancellationRequested();
            sum += count;
            if (sum > limit) throw new IOException("下载文件超出预期大小。");
            output.Write(buffer, 0, count);
            if (sum - last >= 1024 * 1024) { progress(sum); last = sum; }
        }
    }

    private sealed class InstallerDialog : Form
    {
        private readonly CancellationTokenSource cancel = new CancellationTokenSource();
        private readonly Label detail;
        private readonly ProgressBar bar;
        private readonly Button stop;
        private bool busy;

        internal InstallerDialog(string installer)
        {
            Text = "Understand English · Gitee 安装助手";
            Font = new Font("Microsoft YaHei UI", 10);
            ClientSize = new Size(470, 175);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            StartPosition = FormStartPosition.CenterScreen;
            MaximizeBox = false;
            detail = new Label { Left = 24, Top = 23, Width = 422, Height = 48, Text = "准备下载 Windows 安装包（约 593 MB）…" };
            bar = new ProgressBar { Left = 24, Top = 76, Width = 422, Height = 20 };
            stop = new Button { Left = 347, Top = 115, Width = 99, Height = 32, Text = "取消" };
            Controls.AddRange(new Control[] { detail, bar, stop });
            stop.Click += delegate { cancel.Cancel(); stop.Enabled = false; detail.Text = "正在取消…"; };
            FormClosing += delegate(object sender, FormClosingEventArgs eventArgs) {
                if (busy) { eventArgs.Cancel = true; stop.PerformClick(); }
            };
            Shown += async delegate {
                busy = true;
                try
                {
                    await Task.Run(() => BuildInstaller(installer, null, Report, cancel.Token));
                    cancel.Token.ThrowIfCancellationRequested();
                    Hide();
                    using (var process = Process.Start(new ProcessStartInfo { FileName = installer, UseShellExecute = true }))
                        if (process != null) await Task.Run(() => process.WaitForExit());
                }
                catch (OperationCanceledException) { }
                catch (Exception error)
                {
                    MessageBox.Show("未能完成安装。请检查网络或磁盘空间后重试。\n\n" + error.Message,
                        Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                finally { busy = false; Close(); }
            };
        }

        private void Report(int progress, string status)
        {
            BeginInvoke((Action)(() => {
                if (!cancel.IsCancellationRequested) { detail.Text = status; bar.Value = progress; }
            }));
        }
    }
}
