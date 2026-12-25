// The setup of Wild. One small window, no administrator rights, nothing downloaded: the program is packed onto the end of this file.
// It also takes Wild away again (Windows starts it with --remove from its list of apps).
//   Quietly: Setup.exe --quiet [--to folder] [--desktop] [--startmenu] [--with-windows] [--no-open]
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using Microsoft.Win32;
using IOPath = System.IO.Path;

namespace Wild {
  /// What is being set up, written into the file by make.mjs: name, version, 1 when it is the single plant.
  public static class Info {
    static readonly string[] T = ReadText("info").Split('|');
    public static string Name { get { return T[0]; } }
    public static string Version { get { return T[1]; } }
    public static bool One { get { return T[2] == "1"; } }
    public static string Exe { get { return Name + ".exe"; } }
    public static string Remover { get { return "Remove " + Name + ".exe"; } }
    public static string Home { get { return IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), Name); } }        // the plants
    public static string Place { get { return IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); } }   // the program
    public static string Key { get { return @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Name; } }
    public static Stream Open(string n) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(n); }
    static string ReadText(string n) { using (var r = new StreamReader(Open(n))) return r.ReadToEnd().Trim(); }
  }

  public class Choice { public string To = Info.Place; public string Folder; public bool Desktop, StartMenu, WithWindows, NewSeed, OpenIt = true; }

  /// A part of a file as a stream of its own, so the packed program can be read where it lies.
  class Part : Stream {
    readonly Stream s; readonly long from, size; long at;
    public Part(Stream s, long from, long size) { this.s = s; this.from = from; this.size = size; }
    public override int Read(byte[] b, int o, int n) { n = (int)Math.Min(n, size - at); if (n <= 0) return 0; s.Position = from + at; n = s.Read(b, o, n); at += n; return n; }
    public override long Seek(long o, SeekOrigin w) { at = w == SeekOrigin.Begin ? o : w == SeekOrigin.Current ? at + o : size + o; return at; }
    public override bool CanRead { get { return true; } } public override bool CanSeek { get { return true; } } public override bool CanWrite { get { return false; } }
    public override long Length { get { return size; } } public override long Position { get { return at; } set { at = value; } }
    public override void Flush() { } public override void SetLength(long v) { throw new NotSupportedException(); } public override void Write(byte[] b, int o, int n) { throw new NotSupportedException(); }
  }

  public static class Work {
    static readonly byte[] Mark = Encoding.ASCII.GetBytes("WILD-PACKED-HERE");
    public static string Me { get { return Assembly.GetExecutingAssembly().Location; } }

    /// Puts everything in a new folder first and only then in the place of the old one, so a setup that fails leaves what was there.
    public static void Install(Choice c, Action<double> tell) {
      string to = IOPath.GetFullPath(c.To), fresh = to + ".new", old = to + ".old";
      if (Directory.Exists(to) && Directory.EnumerateFileSystemEntries(to).Any() && !File.Exists(IOPath.Combine(to, Info.Exe))) throw new Problem("There is something else in " + to + ". Nothing was changed.");
      Wipe(fresh); Directory.CreateDirectory(fresh);
      try {
        using (var f = File.OpenRead(Me)) {
          long size = Check(f, x => tell(x * .25));
          using (var zip = new ZipArchive(new Part(f, f.Length - 56 - size, size), ZipArchiveMode.Read)) {
            long all = Math.Max(1, zip.Entries.Sum(e => e.Length)), done = 0; var buf = new byte[1 << 20]; string root = fresh + IOPath.DirectorySeparatorChar;
            foreach (var e in zip.Entries) {
              string p = IOPath.GetFullPath(IOPath.Combine(fresh, e.FullName)); if (!p.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new Problem("This file is damaged. Please download it again.");
              if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(p); continue; }
              Directory.CreateDirectory(IOPath.GetDirectoryName(p));
              using (var i = e.Open()) using (var o = File.Create(p)) { int n; while ((n = i.Read(buf, 0, buf.Length)) > 0) { o.Write(buf, 0, n); done += n; tell(.25 + .7 * done / all); } }
            }
          }
          using (var o = File.Create(IOPath.Combine(fresh, Info.Remover))) { f.Position = 0; Copy(f, o, f.Length - 56 - size); }        // this file without what is packed onto it
        }
        Close(to); Wipe(old); if (Directory.Exists(to)) Again(() => Directory.Move(to, old));
        try { Again(() => Directory.Move(fresh, to)); } catch { if (Directory.Exists(old) && !Directory.Exists(to)) Directory.Move(old, to); throw; }
      } catch { try { Wipe(fresh); } catch { } throw; }
      try { Wipe(old); } catch { }                                                       // a file somebody still holds; the next setup takes it away
      string exe = IOPath.Combine(to, Info.Exe);
      if (c.Desktop) Shortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), exe);
      if (c.StartMenu) Shortcut(Environment.GetFolderPath(Environment.SpecialFolder.Programs), exe);
      if (c.Folder != null) Shortcut(c.Folder, exe);
      using (var k = Registry.CurrentUser.CreateSubKey(Info.Key)) {
        k.SetValue("DisplayName", Info.Name); k.SetValue("DisplayVersion", Info.Version); k.SetValue("DisplayIcon", exe + ",0"); k.SetValue("InstallLocation", to); k.SetValue("Publisher", "Wild");
        k.SetValue("UninstallString", "\"" + IOPath.Combine(to, Info.Remover) + "\" --remove"); k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
        k.SetValue("EstimatedSize", (int)(new DirectoryInfo(to).EnumerateFiles("*", SearchOption.AllDirectories).Sum(x => x.Length) / 1024));
        k.SetValue("Shortcut", c.Folder == null ? "" : IOPath.Combine(c.Folder, Info.Name + ".lnk"));
      }
      tell(1);
      if (c.OpenIt || c.WithWindows) Process.Start(new ProcessStartInfo(exe, ((c.WithWindows ? "--at-startup" + (c.OpenIt ? "" : " --quit") : "") + (c.NewSeed && c.OpenIt ? " --new-seed" : "")).Trim()) { UseShellExecute = false, WorkingDirectory = to });
    }

    /// The end of the file says how long the packed program is and what it must add up to.
    static long Check(FileStream f, Action<double> tell) {
      var end = new byte[56]; if (f.Length < 100) throw new Problem("This file is damaged. Please download it again.");
      f.Position = f.Length - 56; for (int n = 0; n < 56;) n += f.Read(end, n, 56 - n);
      long size = BitConverter.ToInt64(end, 0); if (!end.Skip(40).SequenceEqual(Mark) || size <= 0 || size > f.Length - 56) throw new Problem("This file is not complete. Please download it again.");
      using (var sha = SHA256.Create()) {
        var p = new Part(f, f.Length - 56 - size, size); var b = new byte[1 << 20]; long at = 0; int n; while ((n = p.Read(b, 0, b.Length)) > 0) { sha.TransformBlock(b, 0, n, null, 0); at += n; tell((double)at / size); }
        sha.TransformFinalBlock(b, 0, 0); if (!sha.Hash.SequenceEqual(end.Skip(8).Take(32))) throw new Problem("This file is damaged. Please download it again.");
      }
      return size;
    }
    static void Copy(Stream a, Stream b, long n) { var t = new byte[1 << 16]; while (n > 0) { int k = a.Read(t, 0, (int)Math.Min(t.Length, n)); if (k <= 0) break; b.Write(t, 0, k); n -= k; } }

    /// Asks the Wild of this folder to save and close, and waits for it.
    public static void Close(string to) {
      string exe = IOPath.Combine(to, Info.Exe); Func<Process[]> open = () => Process.GetProcessesByName(Info.Name).Where(p => { try { return string.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase); } catch { return false; } }).ToArray();
      if (!File.Exists(exe) || open().Length == 0) return;
      try { Process.Start(new ProcessStartInfo(exe, "--quit") { UseShellExecute = false }); } catch { }
      for (int i = 0; i < 120; i++) { Thread.Sleep(250); if (open().Length == 0) { Thread.Sleep(300); return; } }
      throw new Problem(Info.Name + " is still open. Close it with a right-click on the flower by the clock, then try again.");
    }
    /// A folder can be held for a moment by a virus scanner that looks at what is new in it.
    static void Again(Action a) { for (int i = 0; ; i++) try { a(); return; } catch (Exception e) { if (i > 24 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(400); } }
    public static void Wipe(string d) { if (Directory.Exists(d)) Again(() => { if (Directory.Exists(d)) Directory.Delete(d, true); }); }

    static void Shortcut(string folder, string exe) {
      Type t = Type.GetTypeFromProgID("WScript.Shell"); object sh = Activator.CreateInstance(t); object l = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { IOPath.Combine(folder, Info.Name + ".lnk") }); Type k = l.GetType();
      Action<string, object> set = (n, v) => k.InvokeMember(n, BindingFlags.SetProperty, null, l, new[] { v });
      set("TargetPath", exe); set("WorkingDirectory", IOPath.GetDirectoryName(exe)); set("IconLocation", exe + ",0"); set("Description", Info.One ? "Your plant" : "Your garden"); k.InvokeMember("Save", BindingFlags.InvokeMethod, null, l, null);
    }
    static string Target(string lnk) { try { Type t = Type.GetTypeFromProgID("WScript.Shell"); object l = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, Activator.CreateInstance(t), new object[] { lnk }); return (string)l.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, l, null); } catch { return ""; } }

    /// Takes the program away. The plants stay unless that was asked for.
    public static void Remove(string to, bool plantsToo) {
      Close(to); string exe = IOPath.Combine(to, Info.Exe), extra = null; using (var k = Registry.CurrentUser.OpenSubKey(Info.Key)) if (k != null) extra = k.GetValue("Shortcut") as string;
      foreach (var l in new[] { IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Info.Name + ".lnk"), IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Info.Name + ".lnk"), extra })
        if (!string.IsNullOrEmpty(l) && File.Exists(l) && string.Equals(Target(l), exe, StringComparison.OrdinalIgnoreCase)) try { File.Delete(l); } catch { }
      using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true)) if (k != null) foreach (var n in k.GetValueNames()) if (((k.GetValue(n) as string) ?? "").IndexOf(exe, StringComparison.OrdinalIgnoreCase) >= 0) k.DeleteValue(n, false);
      Registry.CurrentUser.DeleteSubKeyTree(Info.Key, false);
      if (File.Exists(exe)) Wipe(to);
      if (plantsToo) Wipe(Info.Home);
    }
  }
  public class Problem : Exception { public Problem(string s) : base(s) { } }

  public static class Program {
    [STAThread] public static int Main(string[] a) {
      Func<string, bool> has = n => a.Contains(n, StringComparer.OrdinalIgnoreCase); Func<string, string> after = n => { int i = Array.FindIndex(a, x => string.Equals(x, n, StringComparison.OrdinalIgnoreCase)); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; };
      bool first; using (new Mutex(true, "Wild setup " + Info.Name, out first)) {
        if (!first && !has("--remove")) return 2;
        if (has("--remove")) {
          // a program cannot take away the folder it is running from, so a copy of it does that
          string here = IOPath.GetDirectoryName(Work.Me), of = after("--of");
          if (of == null) { string t = IOPath.Combine(IOPath.GetTempPath(), "Remove " + Info.Name + " " + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe"); File.Copy(Work.Me, t); Process.Start(new ProcessStartInfo(t, "--remove --of \"" + here + "\"" + (has("--quiet") ? " --quiet" : "")) { UseShellExecute = false }); return 0; }
          if (has("--quiet")) { try { Work.Remove(of, false); return 0; } catch { return 1; } }
          new Application().Run(new Page(of)); return 0;
        }
        if (has("--quiet")) {
          var c = new Choice { Desktop = has("--desktop"), StartMenu = has("--startmenu"), WithWindows = has("--with-windows"), OpenIt = !has("--no-open") }; if (after("--to") != null) c.To = after("--to");
          try { Work.Install(c, x => { }); return 0; } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
        }
        new Application().Run(new Page(null)); return 0;
      }
    }
  }

  /// The one window.
  public class Page : Window {
    static readonly Brush Ink = B("#F4F1EA"), Soft = B("#B9BBB4"), Gold = B("#E6C98A"), Dark = B("#1B1E1D");
    static readonly FontFamily Serif = new FontFamily("Sitka Heading, Sitka Text, Constantia, Georgia"), Sans = new FontFamily("Segoe UI Variable Text, Segoe UI");
    readonly Grid right = new Grid { Margin = new Thickness(34, 40, 34, 28) }; readonly string remove; string folder; bool busy; System.Windows.Shapes.Path stem; readonly List<UIElement> leaves = new List<UIElement>(); double shown;
    static Brush B(string c) { var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(c)); b.Freeze(); return b; }

    public Page(string remove) {
      this.remove = remove; Title = remove == null ? Info.Name + " Setup" : "Remove " + Info.Name; Width = 780; Height = 500; WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent; ResizeMode = ResizeMode.CanMinimize; WindowStartupLocation = WindowStartupLocation.CenterScreen; FontFamily = Sans; FontSize = 14; Foreground = Ink; UseLayoutRounding = true;
      TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal); var pic = Read("picture"); Icon = Read("face");
      var g = new Grid(); g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(350) }); g.ColumnDefinitions.Add(new ColumnDefinition());
      var art = new Border { CornerRadius = new CornerRadius(14, 0, 0, 14), Background = new ImageBrush(pic) { Stretch = Stretch.UniformToFill } }; g.Children.Add(art); Grid.SetColumn(right, 1); g.Children.Add(right);
      var x = new Button { Content = "\u2715", Template = Flat(8), Background = Brushes.Transparent, Foreground = Soft, Width = 34, Height = 30, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(8), Cursor = Cursors.Hand }; System.Windows.Automation.AutomationProperties.SetName(x, "Close"); x.Click += (s, e) => Close(); Grid.SetColumn(x, 1); g.Children.Add(x);
      Content = new Border { CornerRadius = new CornerRadius(14), Background = B("#1C1F1E"), BorderBrush = B("#33383600"), BorderThickness = new Thickness(0), Margin = new Thickness(16), Child = g, Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 24, ShadowDepth = 4, Opacity = .5, Color = Colors.Black } };
      MouseLeftButtonDown += (s, e) => { try { DragMove(); } catch { } }; Closing += (s, e) => { if (busy) e.Cancel = true; }; KeyDown += (s, e) => { if (e.Key == Key.Escape) Close(); };
      if (remove == null) Ask(); else AskRemove();
    }
    static BitmapImage Read(string n) { var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.StreamSource = Info.Open(n); b.EndInit(); b.Freeze(); return b; }
    static ControlTemplate Flat(int r) { return (ControlTemplate)XamlReader.Parse("<ControlTemplate TargetType='Button' xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'><Border x:Name='b' CornerRadius='" + r + "' Background='{TemplateBinding Background}' Padding='{TemplateBinding Padding}'><Grid><Border x:Name='h' Background='#22FFFFFF' CornerRadius='" + r + "' Margin='-18,-9' Opacity='0'/><ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/></Grid></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='.82'/></Trigger><Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='b' Property='BorderBrush' Value='#E6C98A'/><Setter TargetName='b' Property='BorderThickness' Value='2'/></Trigger></ControlTemplate.Triggers></ControlTemplate>"); }
    static ControlTemplate Tick() { return (ControlTemplate)XamlReader.Parse("<ControlTemplate TargetType='CheckBox' xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'><StackPanel Orientation='Horizontal' Background='Transparent'><Border x:Name='b' Width='20' Height='20' CornerRadius='6' BorderThickness='1.5' BorderBrush='#6B716D' Background='#00000000'><Path x:Name='t' Data='M4,8.6 L7.4,12 L13.2,5.4' Stroke='#1B1E1D' StrokeThickness='2.2' StrokeStartLineCap='Round' StrokeEndLineCap='Round' Visibility='Hidden'/></Border><ContentPresenter Margin='12,0,0,0' VerticalAlignment='Center'/></StackPanel><ControlTemplate.Triggers><Trigger Property='IsChecked' Value='True'><Setter TargetName='b' Property='Background' Value='#E6C98A'/><Setter TargetName='b' Property='BorderBrush' Value='#E6C98A'/><Setter TargetName='t' Property='Visibility' Value='Visible'/></Trigger><Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='b' Property='BorderBrush' Value='#F4F1EA'/></Trigger></ControlTemplate.Triggers></ControlTemplate>"); }
    static TextBlock Text(string s, double size, Brush c, FontFamily f = null, bool italic = false) { return new TextBlock { Text = s, FontSize = size, Foreground = c, FontFamily = f ?? Sans, FontStyle = italic ? FontStyles.Italic : FontStyles.Normal, TextWrapping = TextWrapping.Wrap, LineHeight = size * 1.42 }; }
    CheckBox Box(string s, bool on) { return new CheckBox { Content = s, IsChecked = on, Template = Tick(), Foreground = Ink, Margin = new Thickness(0, 6, 0, 6), Cursor = Cursors.Hand, HorizontalAlignment = HorizontalAlignment.Left, FocusVisualStyle = null }; }
    Button Main(string s, Action go) { var b = new Button { Content = s, Template = Flat(10), Background = Ink, Foreground = Dark, FontSize = 15, Padding = new Thickness(26, 11, 26, 12), Cursor = Cursors.Hand, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom, FocusVisualStyle = null, IsDefault = true }; b.Click += (o, e) => go(); return b; }
    void Set(params UIElement[] L) { right.Children.Clear(); foreach (var e in L) right.Children.Add(e); }

    void Ask() {
      bool again = File.Exists(IOPath.Combine(Info.Place, Info.Exe)), here = Info.One && HasPlant(); var p = new StackPanel();
      p.Children.Add(Text(here ? "Your plant is still here" : again ? "A newer " + Info.Name : Info.One ? "One plant, only yours" : "A garden for your desktop", 28, Ink, Serif, true));
      var t = Text(again || here ? (Info.One ? "Your plant stays exactly as it is and goes on growing." : "Your plants stay exactly as they are and go on growing.") : Info.One ? "Its seed is drawn when you open it, and nobody has ever seen what it will become." : "Plants that grow and change by themselves, each from a seed nobody has seen before.", 14, Soft); t.Margin = new Thickness(0, 8, 0, 20); p.Children.Add(t);
      var h = Text("Put its icon", 12.5, Soft); h.Margin = new Thickness(0, 0, 0, 3); p.Children.Add(h);
      CheckBox d = Box("on the desktop", true), s = Box("in the Start menu", true), o = Box("in another folder", false), w = Box("Open it when Windows starts", false); p.Children.Add(d); p.Children.Add(s); p.Children.Add(o);
      o.Click += (x, e) => { folder = null; if (o.IsChecked == true) { using (var f = new System.Windows.Forms.FolderBrowserDialog { Description = "Where should the icon go?" }) if (f.ShowDialog() == System.Windows.Forms.DialogResult.OK) folder = f.SelectedPath; if (folder == null) o.IsChecked = false; } o.Content = folder == null ? "in another folder" : Short(folder); o.ToolTip = folder; };
      var line = new Border { Height = 1, Background = B("#2CF4F1EA"), Margin = new Thickness(0, 12, 0, 12) }; p.Children.Add(line);
      if (again) { d.IsChecked = File.Exists(IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Info.Name + ".lnk")); s.IsChecked = File.Exists(IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Info.Name + ".lnk")); } else p.Children.Add(w); if (again) line.Visibility = Visibility.Collapsed;
      Func<bool, Choice> all = seed => new Choice { Desktop = d.IsChecked == true, StartMenu = s.IsChecked == true, WithWindows = w.IsChecked == true, Folder = folder, NewSeed = seed };
      var b = Main(again ? "Update" : here ? "Bring it back" : Info.One ? "Plant it" : "Plant the garden", () => Go(all(false))); Loaded += (x, e) => b.Focus(); if (!here) { Set(p, b); return; }
      Set(p, b, Quiet("Begin with a new seed", () => AskNew(() => Go(all(true)))));
    }
    /// Nobody loses the plant they have been growing by running the setup again: a new seed is asked for on purpose, and the plant is only put away.
    void AskNew(Action go) {
      var p = new StackPanel(); p.Children.Add(Text("Begin with a new seed?", 28, Ink, Serif, true)); var t = Text("There is only one place for a plant, so the one you have would be put away and stop growing. It is not deleted: it stays in the folder \u201Cretired\u201D beside where the new one is kept.\n\nYours keeps changing for as long as it lives. There is no better one to look for.", 14, Soft); t.Margin = new Thickness(0, 8, 0, 20); p.Children.Add(t);
      var keep = Main("Keep my plant", Ask); Set(p, keep, Quiet("Plant the new seed", go)); keep.Focus();
    }
    static bool HasPlant() { try { return Directory.EnumerateFiles(IOPath.Combine(Info.Home, "My garden"), "*.json").Any(); } catch { return false; } }
    Button Quiet(string s, Action go) { var b = new Button { Content = s, Template = Flat(10), Background = Brushes.Transparent, Foreground = Soft, FontSize = 13.5, Padding = new Thickness(12, 11, 12, 12), Margin = new Thickness(-12, 0, 0, 0), Cursor = Cursors.Hand, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Bottom, FocusVisualStyle = null }; b.Click += (x, e) => go(); return b; }
    static string Short(string f) { return f.Length < 34 ? "in " + f : "in \u2026" + f.Substring(f.Length - 30); }

    /// While it works a stem grows, with a leaf for every step.
    void Go(Choice c) {
      busy = true; var head = Text(c.NewSeed ? "Planting a new seed" : Info.One && HasPlant() ? "Getting it ready" : Info.One ? "Planting it" : "Planting the garden", 28, Ink, Serif, true); var g = new Canvas { Width = 330, Height = 220, VerticalAlignment = VerticalAlignment.Bottom, HorizontalAlignment = HorizontalAlignment.Left };
      stem = new System.Windows.Shapes.Path { Data = Geometry.Parse("M8,196 C70,196 86,150 132,146 S196,168 226,122 S262,60 322,48"), Stroke = B("#8FB07A"), StrokeThickness = 2.6, StrokeStartLineCap = PenLineCap.Round, StrokeDashCap = PenLineCap.Round, StrokeDashArray = new DoubleCollection { 0, 1000 } }; g.Children.Add(stem); leaves.Clear();
      var line = PathGeometry.CreateFromGeometry(stem.Data); string[] tones = { "#7FA36B", "#93B77C", "#A7C48A", "#C9A9C4", "#D9B98C", "#E3A6A0" };
      for (int i = 0; i < 11; i++) { double at = .1 + i * .085; Point q, dir; line.GetPointAtFractionLength(at, out q, out dir); double a = Math.Atan2(dir.Y, dir.X) * 180 / Math.PI + (i % 2 == 0 ? -58 : 58), z = 1.25 - .5 * at; var m = new TransformGroup(); m.Children.Add(new ScaleTransform(0, 0)); m.Children.Add(new RotateTransform(a)); m.Children.Add(new TranslateTransform(q.X, q.Y)); g.Children.Add(new System.Windows.Shapes.Path { Data = Geometry.Parse("M0,0 C8,-9 20,-9 30,0 C20,9 8,9 0,0 Z"), Fill = B(tones[Math.Min(tones.Length - 1, i * tones.Length / 11)]), RenderTransform = m, Tag = new[] { at, z } }); leaves.Add(g.Children[g.Children.Count - 1]); }
      Set(head, g); double want = 0; Grown(0); EventHandler step = (x, e) => { shown += (want - shown) * .12; Grown(shown); }; CompositionTarget.Rendering += step;
      Task.Factory.StartNew(() => Work.Install(c, x => want = x), TaskCreationOptions.LongRunning).ContinueWith(t => { busy = false; if (t.Exception == null) { want = 1; Done(head); } else { CompositionTarget.Rendering -= step; Failed(t.Exception.GetBaseException(), Ask); } }, TaskScheduler.FromCurrentSynchronizationContext());
    }
    public void Grown(double x) {
      const double full = 163; stem.StrokeDashArray = new DoubleCollection { Math.Max(0, x) * full, 1000 };
      foreach (var l in leaves) { var a = (double[])((FrameworkElement)l).Tag; double k = Math.Max(0, Math.Min(1, (x - a[0]) / .09)); k = k * k * (3 - 2 * k) * a[1]; var s = (ScaleTransform)((TransformGroup)l.RenderTransform).Children[0]; s.ScaleX = s.ScaleY = k; }
    }
    void Done(TextBlock head) {
      head.Text = Info.One ? "It is planted" : "Your garden is planted"; var t = Text("Look along the bottom of your screen. It can take half a minute the first time. Hold the mouse on " + (Info.One ? "it" : "a plant") + " to water it. The settings are in the small flower by the clock.", 14, Soft); t.Margin = new Thickness(0, 50, 0, 0); right.Children.Add(t);
      right.Children.Add(Main("Close", Close));
    }
    void Failed(Exception e, Action again) { var p = new StackPanel(); p.Children.Add(Text("That did not work", 28, Ink, Serif, true)); var t = Text(e is Problem ? e.Message : e.Message + "\n\nNothing you had was changed.", 14, Soft); t.Margin = new Thickness(0, 12, 0, 0); p.Children.Add(t); Set(p, Main("Try again", again)); }

    void AskRemove() {
      var p = new StackPanel(); p.Children.Add(Text("Remove " + Info.Name + "?", 28, Ink, Serif, true)); var t = Text(Info.One ? "Your plant can stay on this computer. If you ever set it up again, it will be there and will have gone on growing." : "Your plants can stay on this computer. If you ever set it up again, they will be there and will have gone on growing.", 14, Soft); t.Margin = new Thickness(0, 10, 0, 22); p.Children.Add(t);
      var k = Box(Info.One ? "Keep my plant" : "Keep my plants", true); p.Children.Add(k); var warn = Text(Info.One ? "Your plant will be deleted for good. Nobody can grow it again." : "All your plants will be deleted for good. Nobody can grow them again.", 13, B("#E9A79B")); warn.Margin = new Thickness(0, 8, 0, 0); warn.Visibility = Visibility.Hidden; p.Children.Add(warn); k.Click += (o, e) => warn.Visibility = k.IsChecked == true ? Visibility.Hidden : Visibility.Visible;
      Set(p, Main("Remove", () => { busy = true; bool too = k.IsChecked != true; Set(Text("Removing it", 28, Ink, Serif, true)); Task.Factory.StartNew(() => Work.Remove(remove, too)).ContinueWith(r => { busy = false; if (r.Exception != null) { Failed(r.Exception.GetBaseException(), AskRemove); return; } var q = new StackPanel(); q.Children.Add(Text("It is gone", 28, Ink, Serif, true)); var u = Text(too ? "" : Info.One ? "Your plant is safe in " + Info.Home + "." : "Your plants are safe in " + Info.Home + ".", 14, Soft); u.Margin = new Thickness(0, 10, 0, 0); q.Children.Add(u); Set(q, Main("Close", Close)); }, TaskScheduler.FromCurrentSynchronizationContext()); }));
    }
  }
}
