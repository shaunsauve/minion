using System;
using System.Diagnostics;
using System.Text;

// Chrome starts the manifest path as an exe and sends a non-exe through cmd.exe.
// The three constants are filled in at install from the installing node's execPath,
// this checkout's tray/bin/minion, and the browser name. A PATH scan is wrong here:
// Windows splits PATH on ';', and a drive letter already contains ':'.
class Program
{
    const string NodePath = @"MINION_NODE_PATH";
    const string ScriptPath = @"MINION_SCRIPT_PATH";
    const string Browser = @"MINION_BROWSER_NAME";

    static string Quote(string arg)
    {
        if (string.IsNullOrEmpty(arg)) return "\"\"";
        bool needs = arg.IndexOfAny(new char[] { ' ', '\t', '\n', '\v', '"' }) >= 0;
        if (!needs) return arg;
        var sb = new StringBuilder();
        sb.Append('"');
        int bs = 0;
        foreach (char c in arg)
        {
            if (c == '\\') { bs++; continue; }
            if (c == '"')
            {
                sb.Append('\\', bs * 2 + 1);
                sb.Append('"');
                bs = 0;
                continue;
            }
            if (bs > 0) { sb.Append('\\', bs); bs = 0; }
            sb.Append(c);
        }
        if (bs > 0) sb.Append('\\', bs * 2);
        sb.Append('"');
        return sb.ToString();
    }

    static int Main(string[] args)
    {
        try
        {
            var psi = new ProcessStartInfo();
            psi.FileName = NodePath;
            psi.UseShellExecute = false;
            psi.RedirectStandardInput = false;
            psi.RedirectStandardOutput = false;
            psi.RedirectStandardError = false;
            var sb = new StringBuilder();
            sb.Append(Quote(ScriptPath));
            sb.Append(" host --browser ");
            sb.Append(Quote(Browser));
            foreach (string a in args)
            {
                sb.Append(' ');
                sb.Append(Quote(a));
            }
            psi.Arguments = sb.ToString();
            Process child = Process.Start(psi);
            if (child == null) return 1;
            child.WaitForExit();
            return child.ExitCode;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
