param(
    [Parameter(Mandatory)][string]$SigningKey,
    [string]$Sdk=$env:ANDROID_HOME,
    [string]$Jdk=$env:JAVA_HOME,
    [string]$OutputDirectory=(Join-Path $PSScriptRoot 'build\lab'),
    [string]$MihonCache,
    [ValidateSet('Lab','Preview')][string]$Variant='Lab'
)
$ErrorActionPreference='Stop'
$root=Join-Path $OutputDirectory ("source-"+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $root | Out-Null
foreach($name in 'assets','res','src','mihon','Build.ps1','Build-MihonRuntime.ps1'){
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $root -Recurse
}
$manifest=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'AndroidManifest.xml'))
$package='ru.lenta.reader.'+$Variant.ToLowerInvariant()
$manifest=$manifest.Replace('package="ru.lenta.reader"',('package="'+$package+'"')).Replace('ru.lenta.reader.updates',($package+'.updates')).Replace('android:name=".','android:name="ru.lenta.reader.')
$manifest=[regex]::Replace($manifest,'android:label="[^"]*"',('android:label="МангаЛента '+$Variant+'"'))
[IO.File]::WriteAllText((Join-Path $root 'AndroidManifest.xml'),$manifest)
$java=Join-Path $root 'src\ru\lenta\reader\Reader.java'
[IO.File]::WriteAllText($java,[IO.File]::ReadAllText($java).Replace('web=new WebView(this);','WebView.setWebContentsDebuggingEnabled(true); web=new WebView(this);'))
& (Join-Path $root 'Build.ps1') -Sdk $Sdk -Jdk $Jdk -SigningKey $SigningKey -OutputDirectory $OutputDirectory -MihonCache $MihonCache
