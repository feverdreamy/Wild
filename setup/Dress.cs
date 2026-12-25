// Gives the program its own name and flower: copies the name, version and icon of one file onto another. Used by make.mjs.
//   Dress.exe from.exe to.exe
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
static class Dress {
  delegate bool Name(IntPtr m, IntPtr t, IntPtr n, IntPtr p); delegate bool Lang(IntPtr m, IntPtr t, IntPtr n, ushort l, IntPtr p);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string f, IntPtr r, uint flags);
  [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr m);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool EnumResourceNames(IntPtr m, IntPtr t, Name f, IntPtr p);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool EnumResourceLanguages(IntPtr m, IntPtr t, IntPtr n, Lang f, IntPtr p);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr FindResourceEx(IntPtr m, IntPtr t, IntPtr n, ushort l);
  [DllImport("kernel32")] static extern IntPtr LoadResource(IntPtr m, IntPtr r); [DllImport("kernel32")] static extern IntPtr LockResource(IntPtr r); [DllImport("kernel32")] static extern int SizeofResource(IntPtr m, IntPtr r);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr BeginUpdateResource(string f, bool clear);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool UpdateResource(IntPtr h, IntPtr t, IntPtr n, ushort l, byte[] d, int size);
  [DllImport("kernel32", SetLastError = true)] static extern bool EndUpdateResource(IntPtr h, bool drop);
  class One { public object Id; public ushort L; public int T; public byte[] D; }
  static List<One> Read(string f) {
    var all = new List<One>(); IntPtr m = LoadLibraryEx(f, IntPtr.Zero, 0x22); if (m == IntPtr.Zero) throw new Win32Exception();
    foreach (int t in new[] { 3, 14, 16 }) { int kind = t; EnumResourceNames(m, (IntPtr)t, (a, b, n, p) => { object id = (long)n >> 16 == 0 ? (object)(int)n : Marshal.PtrToStringUni(n);
      EnumResourceLanguages(m, (IntPtr)kind, n, (a2, b2, n2, l, p2) => { IntPtr r = FindResourceEx(m, (IntPtr)kind, n, l); var d = new byte[SizeofResource(m, r)]; Marshal.Copy(LockResource(LoadResource(m, r)), d, 0, d.Length); all.Add(new One { Id = id, L = l, T = kind, D = d }); return true; }, IntPtr.Zero); return true; }, IntPtr.Zero); }
    FreeLibrary(m); return all;
  }
  static void Put(IntPtr h, One o, byte[] d) { bool text = o.Id is string; IntPtr n = text ? Marshal.StringToHGlobalUni((string)o.Id) : (IntPtr)(int)o.Id; if (!UpdateResource(h, (IntPtr)o.T, n, o.L, d, d == null ? 0 : d.Length)) throw new Win32Exception(); if (text) Marshal.FreeHGlobal(n); }
  static int Main(string[] a) {
    var from = Read(a[0]); var old = Read(a[1]); IntPtr h = BeginUpdateResource(a[1], false); if (h == IntPtr.Zero) throw new Win32Exception();
    foreach (var o in old) Put(h, o, null); foreach (var o in from) Put(h, o, o.D); if (!EndUpdateResource(h, false)) throw new Win32Exception(); return 0;
  }
}
