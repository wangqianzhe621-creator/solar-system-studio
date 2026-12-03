using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace SolarSystemStudio
{
    internal static class Launcher
    {
        private const string ResourceName = "SolarSystemStudio.dist.zip";
        private static readonly Dictionary<string, string> MimeTypes = BuildMimeTypes();

        [STAThread]
        private static int Main(string[] args)
        {
            bool selfTest = false;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (string.Equals(args[i], "--self-test", StringComparison.OrdinalIgnoreCase))
                    {
                        selfTest = true;
                    }
                }
            }

            Dictionary<string, byte[]> assets;
            try
            {
                assets = LoadEmbeddedAssets();
            }
            catch (Exception ex)
            {
                if (selfTest)
                {
                    Console.Error.WriteLine("Failed to load embedded assets: " + ex.Message);
                    return 2;
                }
                MessageBox.Show(
                    "无法加载内置太阳系资源包：\n" + ex.Message,
                    "Solar System Studio",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 2;
            }

            EmbeddedHttpServer server = new EmbeddedHttpServer(assets);
            try
            {
                server.Start();
            }
            catch (Exception ex)
            {
                if (selfTest)
                {
                    Console.Error.WriteLine("Failed to start loopback HTTP server: " + ex.Message);
                    return 3;
                }
                MessageBox.Show(
                    "无法启动本地 Web 服务：\n" + ex.Message,
                    "Solar System Studio",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 3;
            }

            try
            {
                if (selfTest)
                {
                    return RunSelfTest(server.Port, assets);
                }

                string url = "http://127.0.0.1:" + server.Port + "/";
                RunDesktopApp(url, server);
                return 0;
            }
            finally
            {
                server.Stop();
            }
        }

        private static Dictionary<string, string> BuildMimeTypes()
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            map[".html"] = "text/html; charset=utf-8";
            map[".htm"] = "text/html; charset=utf-8";
            map[".js"] = "application/javascript; charset=utf-8";
            map[".mjs"] = "application/javascript; charset=utf-8";
            map[".css"] = "text/css; charset=utf-8";
            map[".json"] = "application/json; charset=utf-8";
            map[".svg"] = "image/svg+xml";
            map[".png"] = "image/png";
            map[".jpg"] = "image/jpeg";
            map[".jpeg"] = "image/jpeg";
            map[".webp"] = "image/webp";
            map[".ico"] = "image/x-icon";
            map[".glb"] = "model/gltf-binary";
            map[".gltf"] = "model/gltf+json";
            map[".woff2"] = "font/woff2";
            map[".wasm"] = "application/wasm";
            return map;
        }

        private static Dictionary<string, byte[]> LoadEmbeddedAssets()
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(ResourceName))
            {
                if (stream == null)
                {
                    throw new InvalidOperationException("Missing embedded manifest resource: " + ResourceName);
                }

                Dictionary<string, byte[]> map = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
                using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in archive.Entries)
                    {
                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            continue;
                        }
                        string key = entry.FullName.Replace('\\', '/').TrimStart('/');
                        using (Stream entryStream = entry.Open())
                        using (MemoryStream ms = new MemoryStream())
                        {
                            entryStream.CopyTo(ms);
                            map[key] = ms.ToArray();
                        }
                    }
                }
                return map;
            }
        }

        private static int RunSelfTest(int port, Dictionary<string, byte[]> assets)
        {
            if (!assets.ContainsKey("index.html"))
            {
                Console.Error.WriteLine("Self-test failed: index.html missing in embedded archive.");
                return 10;
            }

            List<string> pathsToVerify = new List<string>();
            pathsToVerify.Add("/");

            string firstJs = null;
            string firstTex = null;
            foreach (string key in assets.Keys)
            {
                if (firstJs == null && key.StartsWith("assets/", StringComparison.OrdinalIgnoreCase) &&
                    key.EndsWith(".js", StringComparison.OrdinalIgnoreCase))
                {
                    firstJs = "/" + key;
                }
                else if (firstTex == null && key.StartsWith("textures/", StringComparison.OrdinalIgnoreCase))
                {
                    firstTex = "/" + key;
                }
            }

            if (firstJs != null) pathsToVerify.Add(firstJs);
            if (firstTex != null) pathsToVerify.Add(firstTex);

            for (int i = 0; i < pathsToVerify.Count; i++)
            {
                string reqPath = pathsToVerify[i];
                string key = reqPath == "/" ? "index.html" : reqPath.TrimStart('/');
                int expectedLen = assets[key].Length;

                int actualStatus;
                int actualLen;
                if (!FetchLoopback(port, reqPath, out actualStatus, out actualLen))
                {
                    Console.Error.WriteLine("Self-test HTTP error for " + reqPath);
                    return 11;
                }
                if (actualStatus != 200 || actualLen != expectedLen)
                {
                    Console.Error.WriteLine(
                        "Self-test mismatch for " + reqPath +
                        ": status=" + actualStatus +
                        ", actualBytes=" + actualLen +
                        ", expectedBytes=" + expectedLen
                    );
                    return 12;
                }
            }

            Console.WriteLine("Self-test passed (" + assets.Count + " assets verified on 127.0.0.1:" + port + ").");
            return 0;
        }

        private static bool FetchLoopback(int port, string path, out int statusCode, out int bodyLength)
        {
            statusCode = 0;
            bodyLength = 0;
            using (TcpClient client = new TcpClient())
            {
                client.Connect(IPAddress.Loopback, port);
                client.ReceiveTimeout = 5000;
                client.SendTimeout = 5000;

                using (NetworkStream ns = client.GetStream())
                {
                    string req = "GET " + path + " HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\nConnection: close\r\n\r\n";
                    byte[] reqBytes = Encoding.ASCII.GetBytes(req);
                    ns.Write(reqBytes, 0, reqBytes.Length);
                    ns.Flush();

                    using (MemoryStream ms = new MemoryStream())
                    {
                        byte[] buf = new byte[8192];
                        int read;
                        while ((read = ns.Read(buf, 0, buf.Length)) > 0)
                        {
                            ms.Write(buf, 0, read);
                        }

                        byte[] raw = ms.ToArray();
                        int headerEnd = FindHeaderEnd(raw);
                        if (headerEnd < 0) return false;

                        string headerText = Encoding.ASCII.GetString(raw, 0, headerEnd);
                        string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                        if (lines.Length == 0) return false;

                        string[] statusParts = lines[0].Split(' ');
                        if (statusParts.Length < 2 || !int.TryParse(statusParts[1], out statusCode))
                        {
                            return false;
                        }

                        bodyLength = raw.Length - (headerEnd + 4);
                        return true;
                    }
                }
            }
        }

        private static int FindHeaderEnd(byte[] data)
        {
            for (int i = 0; i <= data.Length - 4; i++)
            {
                if (data[i] == 13 && data[i + 1] == 10 && data[i + 2] == 13 && data[i + 3] == 10)
                {
                    return i;
                }
            }
            return -1;
        }

        private static string FindAppBrowserExecutable()
        {
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(local, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }
            return null;
        }

        private static Process LaunchAppWindow(string url)
        {
            string browserPath = FindAppBrowserExecutable();
            if (browserPath != null)
            {
                string profileDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "SolarSystemStudio",
                    "Profile"
                );
                try { Directory.CreateDirectory(profileDir); } catch { }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browserPath;
                psi.Arguments =
                    "--app=\"" + url + "\" " +
                    "--user-data-dir=\"" + profileDir + "\" " +
                    "--window-size=1440,900 " +
                    "--no-first-run --no-default-browser-check";
                psi.UseShellExecute = false;
                return Process.Start(psi);
            }

            ProcessStartInfo fallbackPsi = new ProcessStartInfo();
            fallbackPsi.FileName = url;
            fallbackPsi.UseShellExecute = true;
            return Process.Start(fallbackPsi);
        }

        private static void RunDesktopApp(string url, EmbeddedHttpServer server)
        {
            DateTime launchedAt = DateTime.UtcNow;
            Process appProc = null;
            try
            {
                appProc = LaunchAppWindow(url);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "无法启动浏览器窗口，请手动打开：\n" + url + "\n\n错误：" + ex.Message,
                    "Solar System Studio",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }

            if (appProc != null && FindAppBrowserExecutable() != null)
            {
                appProc.WaitForExit();
                TimeSpan lifetime = DateTime.UtcNow - launchedAt;
                if (lifetime.TotalSeconds >= 2.5)
                {
                    return;
                }
            }

            // Fallback tray host when Edge/Chrome handed off to an existing instance or default browser was used
            Application.EnableVisualStyles();
            using (TrayContext tray = new TrayContext(url))
            {
                Application.Run(tray);
            }
            GC.KeepAlive(server);
        }

        private sealed class TrayContext : ApplicationContext
        {
            private readonly string _url;
            private readonly NotifyIcon _icon;

            public TrayContext(string url)
            {
                _url = url;
                ContextMenu menu = new ContextMenu();
                menu.MenuItems.Add(new MenuItem("打开太阳系探索", OnOpenClick));
                menu.MenuItems.Add(new MenuItem("-"));
                menu.MenuItems.Add(new MenuItem("退出程序", OnExitClick));

                _icon = new NotifyIcon();
                _icon.Icon = SystemIcons.Application;
                _icon.Text = "Solar System Studio // 3D 太阳系探索";
                _icon.ContextMenu = menu;
                _icon.Visible = true;
                _icon.DoubleClick += OnOpenClick;
            }

            private void OnOpenClick(object sender, EventArgs e)
            {
                try { LaunchAppWindow(_url); } catch { }
            }

            private void OnExitClick(object sender, EventArgs e)
            {
                _icon.Visible = false;
                ExitThread();
            }

            protected override void Dispose(bool disposing)
            {
                if (disposing)
                {
                    _icon.Visible = false;
                    _icon.Dispose();
                }
                base.Dispose(disposing);
            }
        }

        private sealed class EmbeddedHttpServer
        {
            private readonly Dictionary<string, byte[]> _assets;
            private TcpListener _listener;
            private Thread _acceptThread;
            private volatile bool _running;

            public int Port { get; private set; }

            public EmbeddedHttpServer(Dictionary<string, byte[]> assets)
            {
                _assets = assets;
            }

            public void Start()
            {
                _listener = new TcpListener(IPAddress.Loopback, 0);
                _listener.Start(32);
                Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
                _running = true;

                _acceptThread = new Thread(AcceptLoop);
                _acceptThread.IsBackground = true;
                _acceptThread.Start();
            }

            public void Stop()
            {
                _running = false;
                try
                {
                    if (_listener != null) _listener.Stop();
                }
                catch { }
            }

            private void AcceptLoop()
            {
                while (_running)
                {
                    try
                    {
                        TcpClient client = _listener.AcceptTcpClient();
                        ThreadPool.QueueUserWorkItem(HandleClient, client);
                    }
                    catch
                    {
                        if (!_running) break;
                    }
                }
            }

            private void HandleClient(object state)
            {
                using (TcpClient client = (TcpClient)state)
                {
                    try
                    {
                        client.ReceiveTimeout = 5000;
                        client.SendTimeout = 10000;
                        using (NetworkStream ns = client.GetStream())
                        {
                            string requestLine = ReadRequestLine(ns);
                            if (string.IsNullOrEmpty(requestLine)) return;

                            string[] parts = requestLine.Split(' ');
                            if (parts.Length < 2)
                            {
                                WriteError(ns, 400, "Bad Request");
                                return;
                            }

                            string method = parts[0].ToUpperInvariant();
                            if (method != "GET" && method != "HEAD")
                            {
                                WriteError(ns, 405, "Method Not Allowed");
                                return;
                            }

                            string rawTarget = parts[1];
                            int qIdx = rawTarget.IndexOf('?');
                            if (qIdx >= 0) rawTarget = rawTarget.Substring(0, qIdx);

                            string cleanPath = Uri.UnescapeDataString(rawTarget).Replace('\\', '/').TrimStart('/');
                            if (cleanPath.IndexOf("..", StringComparison.Ordinal) >= 0 ||
                                cleanPath.IndexOf(':') >= 0)
                            {
                                WriteError(ns, 400, "Bad Request");
                                return;
                            }
                            if (cleanPath.Length == 0 || cleanPath.EndsWith("/", StringComparison.Ordinal))
                            {
                                cleanPath = cleanPath + "index.html";
                            }

                            byte[] body;
                            if (!_assets.TryGetValue(cleanPath, out body))
                            {
                                WriteError(ns, 404, "Not Found");
                                return;
                            }

                            string ext = Path.GetExtension(cleanPath);
                            string mime;
                            if (!MimeTypes.TryGetValue(ext, out mime))
                            {
                                mime = "application/octet-stream";
                            }

                            string headers =
                                "HTTP/1.1 200 OK\r\n" +
                                "Content-Type: " + mime + "\r\n" +
                                "Content-Length: " + body.Length + "\r\n" +
                                "Cache-Control: no-cache\r\n" +
                                "Connection: close\r\n\r\n";
                            byte[] headerBytes = Encoding.ASCII.GetBytes(headers);
                            ns.Write(headerBytes, 0, headerBytes.Length);
                            if (method == "GET")
                            {
                                ns.Write(body, 0, body.Length);
                            }
                            ns.Flush();
                        }
                    }
                    catch { }
                }
            }

            private static string ReadRequestLine(NetworkStream ns)
            {
                byte[] buffer = new byte[16384];
                int total = 0;
                while (total < buffer.Length)
                {
                    int read = ns.Read(buffer, total, buffer.Length - total);
                    if (read <= 0) break;
                    total += read;
                    for (int i = 0; i <= total - 4; i++)
                    {
                        if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10)
                        {
                            string text = Encoding.ASCII.GetString(buffer, 0, i);
                            int nl = text.IndexOf("\r\n", StringComparison.Ordinal);
                            return nl >= 0 ? text.Substring(0, nl) : text;
                        }
                    }
                }
                return null;
            }

            private static void WriteError(NetworkStream ns, int code, string reason)
            {
                byte[] msg = Encoding.UTF8.GetBytes(code + " " + reason);
                string headers =
                    "HTTP/1.1 " + code + " " + reason + "\r\n" +
                    "Content-Type: text/plain; charset=utf-8\r\n" +
                    "Content-Length: " + msg.Length + "\r\n" +
                    "Connection: close\r\n\r\n";
                byte[] headerBytes = Encoding.ASCII.GetBytes(headers);
                ns.Write(headerBytes, 0, headerBytes.Length);
                ns.Write(msg, 0, msg.Length);
                ns.Flush();
            }
        }
    }
}
