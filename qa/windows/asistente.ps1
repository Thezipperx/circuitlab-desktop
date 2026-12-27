# Recorre el asistente del instalador o del desinstalador como lo haría una persona: lee cada página, guarda su imagen y
# aprieta el botón para seguir. Lo que ve lo escribe en la salida, una línea por página.
param([string]$Exe,[string]$Salida,[string]$Nombre,[int]$Limite=240,[switch]$SinAbrir)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public static class W{[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,int m,IntPtr w,IntPtr l);}'
$A=[System.Windows.Automation.AutomationElement];$T=[System.Windows.Automation.TreeScope];$todo=[System.Windows.Automation.Condition]::TrueCondition
New-Item -ItemType Directory -Force $Salida | Out-Null
function Foto($n){$r=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$b=New-Object System.Drawing.Bitmap $r.Width,$r.Height;$g=[System.Drawing.Graphics]::FromImage($b);try{$g.CopyFromScreen(0,0,0,0,$b.Size);$b.Save("$Salida\$n.png")}catch{"sin imagen: $_"};$g.Dispose();$b.Dispose()}
$antes=@(Get-Process | ForEach-Object Id)
Start-Process $Exe
$fin=(Get-Date).AddSeconds($Limite);$ultima='';$n=0;$vista=$false
while((Get-Date) -lt $fin){
 Start-Sleep -Milliseconds 400
 # El desinstalador se copia a sí mismo y sigue en otro proceso: se busca la ventana, no el proceso.
 $w=@($A::RootElement.FindAll($T::Children,$todo) | Where-Object {$_.Current.ClassName -eq '#32770' -and $antes -notcontains $_.Current.ProcessId})
 if(-not $w){if($vista){'terminó';exit 0};continue}
 $vista=$true;$v=$w[0]
 $caja=$v.FindFirst($T::Children,(New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty,'#32770')))
 $partes=@($v.FindAll($T::Descendants,$todo) | Where-Object {-not $_.Current.IsOffscreen})
 $texto=($partes | Where-Object {$_.Current.ControlType.ProgrammaticName -match 'Text|Edit|Document|RadioButton|CheckBox'} | ForEach-Object {$_.Current.Name} | Where-Object {$_} | Select-Object -Unique) -join ' | '
 $botones=@($partes | Where-Object {$_.Current.ControlType.ProgrammaticName -match 'Button$' -and $_.Current.ClassName -eq 'Button' -and $_.Current.ControlType.ProgrammaticName -notmatch 'Radio'})
 $listos=@($botones | Where-Object {$_.Current.IsEnabled})
 $firma="$($v.Current.Name) :: $texto :: $(($listos|ForEach-Object{$_.Current.Name}) -join ',')"
 if($firma -eq $ultima){continue}
 $ultima=$firma;$n++;[void][W]::SetForegroundWindow([IntPtr]$v.Current.NativeWindowHandle);Start-Sleep -Milliseconds 300
 "página $n :: $firma";Foto "$Nombre-$n"
 if($SinAbrir){foreach($c in $partes | Where-Object {$_.Current.ControlType.ProgrammaticName -match 'CheckBox' -and $_.Current.Name -match 'Ejecutar|Run'}){[void][W]::SendMessage([IntPtr]$c.Current.NativeWindowHandle,0xF1,[IntPtr]0,[IntPtr]0)}}
 $seguir=$listos | Where-Object {$_.Current.Name -match '^&?(Siguiente|Instalar|Desinstalar|Terminar|Finalizar|Aceptar|Next|Install|Uninstall|Finish|OK)'} | Select-Object -First 1
 if($seguir){[void][W]::PostMessage([IntPtr]$seguir.Current.NativeWindowHandle,0xF5,[IntPtr]0,[IntPtr]0)}
}
"se agotó el tiempo; última página: $ultima";Foto "$Nombre-agotado";exit 1
