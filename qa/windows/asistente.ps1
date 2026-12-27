# Recorre el asistente del instalador o del desinstalador como lo haría una persona: lee cada página, guarda su imagen y
# aprieta el botón para seguir. Lo que ve lo escribe en la salida, una línea por página.
param([string]$Exe,[string]$Salida,[string]$Nombre,[int]$Limite=90,[switch]$SinAbrir)
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class Parte{public IntPtr H;public string Clase,Texto;public int Pid,Tipo;public bool Activa;}
public static class Ventanas{
 delegate bool F(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]static extern bool EnumWindows(F f,IntPtr l);[DllImport("user32.dll")]static extern bool EnumChildWindows(IntPtr p,F f,IntPtr l);
 [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr SendMessageTimeout(IntPtr h,int m,IntPtr w,StringBuilder l,int f,int t,out IntPtr r);
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr h,int i);[DllImport("user32.dll")]static extern int GetWindowThreadProcessId(IntPtr h,out int p);
 [DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,int m,IntPtr w,IntPtr l);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);
 static Parte Leer(IntPtr h){var c=new StringBuilder(256);GetClassName(h,c,256);var t=new StringBuilder(4096);IntPtr r;SendMessageTimeout(h,13,(IntPtr)4096,t,2,500,out r);int p;GetWindowThreadProcessId(h,out p);return new Parte{H=h,Clase=c.ToString(),Texto=t.ToString(),Pid=p,Tipo=GetWindowLong(h,-16)&15,Activa=IsWindowEnabled(h)};}
 public static Parte[] Dialogos(){var l=new List<Parte>();EnumWindows((h,x)=>{if(IsWindowVisible(h)){var c=new StringBuilder(64);GetClassName(h,c,64);if(c.ToString()=="#32770")l.Add(Leer(h));}return true;},IntPtr.Zero);return l.ToArray();}
 public static Parte[] Dentro(IntPtr p){var l=new List<Parte>();EnumChildWindows(p,(h,x)=>{if(IsWindowVisible(h))l.Add(Leer(h));return true;},IntPtr.Zero);return l.ToArray();}
}
'@
New-Item -ItemType Directory -Force $Salida | Out-Null
function Foto($n){$r=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$b=New-Object System.Drawing.Bitmap $r.Width,$r.Height;$g=[System.Drawing.Graphics]::FromImage($b);try{$g.CopyFromScreen(0,0,0,0,$b.Size);$b.Save("$Salida\$n.png")}catch{"sin imagen: $_"};$g.Dispose();$b.Dispose()}
$antes=@(Get-Process | ForEach-Object Id)
Start-Process $Exe
$fin=(Get-Date).AddSeconds($Limite);$ultima='';$n=0;$vista=$false;$falta=0
while((Get-Date) -lt $fin){
 Start-Sleep -Milliseconds 400
 # El desinstalador se copia a sí mismo y sigue en otro proceso: se busca la ventana, no el proceso. La primera es la de
 # más adelante, que puede ser una pregunta sobre el asistente.
 $w=@([Ventanas]::Dialogos() | Where-Object {$antes -notcontains $_.Pid})
 if(-not $w){if($vista -and ++$falta -gt 5){"terminó";exit 0};continue}
 $vista=$true;$falta=0;$v=$w[0];$partes=@([Ventanas]::Dentro($v.H))
 $texto=($partes | Where-Object {$_.Texto -and ($_.Clase -ne 'Button' -or $_.Tipo -ge 2)} | ForEach-Object {$_.Texto -replace '\s+',' '} | Select-Object -Unique) -join ' | '
 $listos=@($partes | Where-Object {$_.Clase -eq 'Button' -and $_.Tipo -lt 2 -and $_.Activa -and $_.Texto})
 $firma="$($v.Texto) :: $texto :: $(($listos|ForEach-Object{$_.Texto}) -join ', ')"
 if($firma -eq $ultima){continue}
 $ultima=$firma;$n++;[void][Ventanas]::SetForegroundWindow($v.H);Start-Sleep -Milliseconds 300
 "página $n :: $firma";Foto "$Nombre-$n"
 if($SinAbrir){foreach($c in $partes | Where-Object {$_.Clase -eq 'Button' -and $_.Tipo -in 2,3 -and $_.Texto -match 'Ejecutar|Run|Iniciar'}){[void][Ventanas]::PostMessage($c.H,0xF5,[IntPtr]0,[IntPtr]0);Start-Sleep -Milliseconds 300}}
 $seguir=$listos | Where-Object {($_.Texto -replace '&','') -match '^(Siguiente|Instalar|Desinstalar|Terminar|Finalizar|Aceptar|Next|Install|Uninstall|Finish|OK|I Agree)'} | Select-Object -First 1
 if($seguir){[void][Ventanas]::PostMessage($seguir.H,0xF5,[IntPtr]0,[IntPtr]0)}
}
"se agotó el tiempo; última página: $ultima";Foto "$Nombre-agotado";exit 1
