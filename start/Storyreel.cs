// Storyreel.exe: the start program of the Storyreel board on Windows.
//
// In the download it lies in the folder Storyreel, next to the folder "app" with everything else. It runs
// app\start_board.bat without a console window and shows a small sign while the board starts. If the start fails,
// it shows what the start file said. A folder dropped on this program goes on to the start file (a portable
// ComfyUI, see start_board.bat).
//
// make_zip.py builds it for the download, with the C# compiler that is part of Windows (.NET Framework 4, which
// every Windows 10 and 11 has). By hand, in this folder:
//   csc -nologo -codepage:65001 -target:winexe -optimize+ -platform:anycpu -win32icon:storyreel.ico
//       -win32manifest:app.manifest -r:System.Windows.Forms.dll -r:System.Drawing.dll -out:Storyreel.exe Storyreel.cs
// With -define:SIGNTEST the program also takes "--sign-picture <file.png>": it saves how the sign looks.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Storyreel")]
[assembly: AssemblyProduct("Storyreel")]
[assembly: AssemblyDescription("Starts the Storyreel board")]
[assembly: AssemblyVersion("1.0.5.0")]
[assembly: AssemblyFileVersion("1.0.5.0")]

static class Start
{
    [DllImport("kernel32.dll")]
    static extern uint GetOEMCP();

    const int Longest = 150;          // seconds. The start file itself gives up after about 45.

    [STAThread]
    static int Main(string[] args)
    {
        // STORYREEL_QUIET=1: no windows. What would be shown goes to the error output. For tests and scripts.
        bool quiet = Environment.GetEnvironmentVariable("STORYREEL_QUIET") == "1";
        string bat = Path.Combine(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app"), "start_board.bat");
        if (!File.Exists(bat))
            return Tell(quiet, 2, "The folder \"app\" is not next to this program.\n\n"
                + "Unpack the whole Storyreel.zip first: right-click it and choose \"Extract All\". "
                + "Then start Storyreel from the unpacked folder.");

        bool first;
        using (Mutex one = new Mutex(true, "Local\\Storyreel.Start", out first))
        {
            if (!first)
                return 0;             // a start is under way: a second double click adds nothing
#if SIGNTEST
            if (args.Length > 1 && args[0] == "--sign-picture")
                return Sign.Picture(args[1]);
#endif
            Process p = new Process();
            StringBuilder said = new StringBuilder();
            try
            {
                p.StartInfo = Command(bat, args);
                DataReceivedEventHandler take = delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) lock (said) said.AppendLine(e.Data);
                };
                p.OutputDataReceived += take;
                p.ErrorDataReceived += take;
                p.Start();
                p.StandardInput.Close();          // a "pause" in the start file then does not wait for a key
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
            }
            catch (Exception e)
            {
                return Tell(quiet, 3, "The start file could not be run.\n\n" + e.Message);
            }
            bool ended = quiet ? p.WaitForExit(Longest * 1000) : Sign.Wait(p, Longest);
            if (!ended)
                return 0;             // still at it after all that time: leave it alone
            Thread.Sleep(200);        // the last lines of what it said
            if (p.ExitCode == 0)
                return 0;
            string text;
            lock (said) text = Clean(said.ToString());
            return Tell(quiet, p.ExitCode, text.Length > 0 ? text : "The board did not start.");
        }
    }

    /// <summary>cmd.exe, without a window, running the start file. A dropped folder goes on as its first argument.</summary>
    static ProcessStartInfo Command(string bat, string[] args)
    {
        // cmd takes away the outermost pair of quotes of what follows /c, so the whole line gets a pair of its own
        StringBuilder line = new StringBuilder("/d /v:off /c \"\"" + bat + "\"");
        if (args.Length > 0 && Directory.Exists(args[0]))
            line.Append(" \"" + args[0].TrimEnd('\\', '/') + "\"");
        line.Append("\"");
        ProcessStartInfo si = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), line.ToString());
        si.UseShellExecute = false;
        si.CreateNoWindow = true;
        si.WorkingDirectory = Path.GetDirectoryName(bat);
        si.RedirectStandardInput = true;
        si.RedirectStandardOutput = true;
        si.RedirectStandardError = true;
        Encoding oem = Encoding.GetEncoding((int)GetOEMCP());    // a batch file writes in the console's old code page
        si.StandardOutputEncoding = oem;
        si.StandardErrorEncoding = oem;
        return si;
    }

    /// <summary>What the start file said, without the line that asks for a key, and not longer than a box can show.</summary>
    static string Clean(string said)
    {
        StringBuilder b = new StringBuilder();
        int empty = 0;
        foreach (string raw in said.Replace("\r", "").Split('\n'))
        {
            string l = raw.TrimEnd();
            if (l.EndsWith(". . .")) continue;                   // "Press any key to continue . . .", in any language
            empty = l.Length == 0 ? empty + 1 : 0;
            if (empty > 1) continue;
            b.Append(l.TrimStart()).Append('\n');
        }
        string text = b.ToString().Trim();
        return text.Length > 1500 ? text.Substring(0, 1500) + "…" : text;
    }

    static int Tell(bool quiet, int code, string text)
    {
        if (quiet)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(text + "\n");
            using (Stream err = Console.OpenStandardError()) err.Write(bytes, 0, bytes.Length);
        }
        else
            MessageBox.Show(text, "Storyreel", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        return code;
    }
}

/// <summary>The small sign on the screen while the board starts: the board's mark, its name, and "starting".</summary>
sealed class Sign : Form
{
    static readonly Color Dark = Color.FromArgb(0x1a, 0x1b, 0x1e), Line = Color.FromArgb(0x34, 0x36, 0x3c);
    static readonly Color Light = Color.FromArgb(0xe6, 0xe7, 0xea), Mid = Color.FromArgb(0xa3, 0xa5, 0xab);
    static readonly Color Copper = Color.FromArgb(0xb5, 0x8d, 0x78);

    readonly Process p;
    readonly int longest;
    readonly Stopwatch time = Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer tick = new System.Windows.Forms.Timer();
    readonly float k;                 // 1 on a usual screen, more on a fine one
    double endedAt = -1;
    bool ended;

    Sign(Process p, int longest)
    {
        this.p = p;
        this.longest = longest;
        using (Graphics g = CreateGraphics()) k = g.DpiX / 96f;
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size((int)(264 * k), (int)(88 * k));
        BackColor = Dark;
        Text = "Storyreel";
        DoubleBuffered = true;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch (Exception) { }
        tick.Interval = 100;
        tick.Tick += delegate { Look(); };
    }

    void Look()
    {
        if (p == null) return;
        if (endedAt < 0 && p.HasExited)
        {
            ended = true;
            if (p.ExitCode != 0) { Close(); return; }            // it failed: the box with the reason comes at once
            endedAt = time.Elapsed.TotalSeconds;                 // it worked: stay until the board's own window is up
        }
        if ((endedAt >= 0 && time.Elapsed.TotalSeconds - endedAt > 0.9) || time.Elapsed.TotalSeconds > longest)
            Close();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        tick.Start();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        using (Pen pen = new Pen(Line)) g.DrawRectangle(pen, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
        // the mark from the board's top bar (three frames side by side, in copper lines), as in the icon: there it is
        // drawn on a 24 grid, here it is 22 wide on a 32 grid
        float u = 40 * k / 32, x = 24 * k, y = 24 * k, s = 22f / 19f;
        float fx = x + 5 * u, fw = 22 * u, fh = 13 * s * u, fy = y + 16 * u - fh / 2, r = 1.5f * s * u;
        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        using (Pen copper = new Pen(Copper, 1.6f * s * u))
        using (System.Drawing.Drawing2D.GraphicsPath frame = new System.Drawing.Drawing2D.GraphicsPath())
        {
            frame.AddArc(fx, fy, 2 * r, 2 * r, 180, 90);
            frame.AddArc(fx + fw - 2 * r, fy, 2 * r, 2 * r, 270, 90);
            frame.AddArc(fx + fw - 2 * r, fy + fh - 2 * r, 2 * r, 2 * r, 0, 90);
            frame.AddArc(fx, fy + fh - 2 * r, 2 * r, 2 * r, 90, 90);
            frame.CloseFigure();
            g.DrawPath(copper, frame);
            foreach (float at in new float[] { 9f, 15f })
            {
                float lx = fx + (at - 2.5f) * s * u;
                g.DrawLine(copper, lx, fy, lx, fy + fh);
            }
        }
        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.Default;
        TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
        using (Font name = new Font("Segoe UI", 13f), small = new Font("Segoe UI", 9.5f))
        {
            TextRenderer.DrawText(g, "Storyreel", name, new Point((int)(84 * k), (int)(21 * k)), Light, Dark, flags);
            TextRenderer.DrawText(g, "starting…", small, new Point((int)(85 * k), (int)(48 * k)), Mid, Dark, flags);
        }
    }

    /// <summary>Shows the sign until the start file has ended. True if it ended, false if it took too long.</summary>
    public static bool Wait(Process p, int longest)
    {
        Application.EnableVisualStyles();
        using (Sign s = new Sign(p, longest))
        {
            Application.Run(s);
            if (!s.ended && p.HasExited) s.ended = true;
            return s.ended;
        }
    }

#if SIGNTEST
    /// <summary>Test build only: saves how the sign looks as a picture.</summary>
    public static int Picture(string path)
    {
        Application.EnableVisualStyles();
        using (Sign s = new Sign(null, 1))
        using (Bitmap b = new Bitmap(s.ClientSize.Width, s.ClientSize.Height))
        {
            s.Show();
            Application.DoEvents();
            s.DrawToBitmap(b, new Rectangle(Point.Empty, s.ClientSize));
            b.Save(path, System.Drawing.Imaging.ImageFormat.Png);
        }
        return 0;
    }
#endif
}
