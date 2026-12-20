param([string]$Sdk=$env:ANDROID_HOME,[string]$Jdk=$env:JAVA_HOME,[string]$OutputDirectory=(Join-Path $PSScriptRoot 'build'),[string]$SigningKey,[string]$MihonCache)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
if (!$Sdk -or !$Jdk) { throw 'Specify -Sdk and -Jdk (Android 35 SDK & JDK 17).' }
$env:JAVA_HOME=$Jdk
$env:Path="$Jdk\bin;$env:Path"
$bt=Join-Path $Sdk 'build-tools\35.0.0'
$platform=Join-Path $Sdk 'platforms\android-35\android.jar'
$classes=Join-Path $OutputDirectory 'classes'
$dex=Join-Path $OutputDirectory 'dex'
New-Item -ItemType Directory -Force $classes,$dex | Out-Null
if(!$MihonCache){$MihonCache=Join-Path $OutputDirectory 'mihon-runtime'}
$mihon=& "$PSScriptRoot/Build-MihonRuntime.ps1" -Cache $MihonCache -Jdk $Jdk -AndroidJar $platform
$classpath=(@($platform)+$mihon.Jars) -join [IO.Path]::PathSeparator
function Run([string]$program,[string[]]$arguments){
    & $program @arguments
    if ($LASTEXITCODE -ne 0) {throw "Build failed: $program"}
}
Run "$Jdk\bin\javac.exe" @('-encoding','UTF-8','-source','8','-target','8','-classpath',$classpath,'-d',$classes,"$PSScriptRoot\src\ru\lenta\reader\Reader.java")
Run "$Jdk\bin\jar.exe" @('cf',"$OutputDirectory\classes.jar",'-C',$classes,'.')
Get-ChildItem -LiteralPath $dex -Filter 'classes*.dex' -File | ForEach-Object {Remove-Item -LiteralPath $_.FullName -Force}
Run "$Jdk\bin\java.exe" (@('-cp',$mihon.DexCompiler,'com.android.tools.r8.D8','--min-api','26','--lib',$platform,'--output',$dex,"$OutputDirectory\classes.jar")+$mihon.Jars)
Run "$bt\aapt2.exe" @('compile','--dir',"$PSScriptRoot\res",'-o',"$OutputDirectory\resources.zip")
Run "$bt\aapt2.exe" @('link','-o',"$OutputDirectory\base.apk",'-I',$platform,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'-A',"$PSScriptRoot\assets","$OutputDirectory\resources.zip")
$dexFiles=Get-ChildItem -LiteralPath $dex -Filter 'classes*.dex' -File
$apk=[IO.Compression.ZipFile]::Open("$OutputDirectory\base.apk",[IO.Compression.ZipArchiveMode]::Update)
try {
    foreach($file in $dexFiles){
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk,$file.FullName,$file.Name) | Out-Null
    }
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk,$mihon.License,'assets/mihon-license.txt') | Out-Null
    foreach($library in $mihon.Jars){
        $jar=[IO.Compression.ZipFile]::OpenRead($library)
        try {
            foreach($entry in $jar.Entries){
                if(!$entry.Name -or ($entry.FullName -notmatch '(\.kotlin_builtins$|^META-INF/services/|^okhttp3/internal/publicsuffix/[^/]+\.(gz|list|txt)$)')){continue}
                if($null -ne $apk.GetEntry($entry.FullName)){continue}
                $destination=$apk.CreateEntry($entry.FullName).Open()
                try {
                    $source=$entry.Open()
                    try{$source.CopyTo($destination)}finally{$source.Dispose()}
                }finally{$destination.Dispose()}
            }
        }finally{$jar.Dispose()}
    }
    $nativeArchive=[IO.Compression.ZipFile]::OpenRead($mihon.NativeArchive)
    try {
        foreach($entry in $nativeArchive.Entries){
            if($entry.FullName -notmatch '^jni/[a-zA-Z0-9_-]+/[^/]+\.so$'){continue}
            $destination=$apk.CreateEntry('lib/'+$entry.FullName.Substring(4),[IO.Compression.CompressionLevel]::NoCompression).Open()
            try{
                $source=$entry.Open()
                try{$source.CopyTo($destination)}finally{$source.Dispose()}
            }finally{$destination.Dispose()}
        }
    }finally{$nativeArchive.Dispose()}
}finally{$apk.Dispose()}
Run "$bt\zipalign.exe" @('-P','16','-f','4',"$OutputDirectory\base.apk","$OutputDirectory\aligned.apk")
if(!$SigningKey -or !(Test-Path -LiteralPath $SigningKey)){throw 'Pass -SigningKey with the existing PKCS12 signing keystore. Keep it outside the repository.'}
$manifest=[xml](Get-Content -LiteralPath "$PSScriptRoot/AndroidManifest.xml" -Raw -Encoding utf8)
$version=$manifest.manifest.GetAttribute('versionName','http://schemas.android.com/apk/res/android')
Run "$bt\apksigner.bat" @('sign','--ks',$SigningKey,'--ks-pass','env:MANGALENTA_SIGNING_PASSWORD','--out',"$OutputDirectory\MangaLenta-$version.apk","$OutputDirectory\aligned.apk")
Run "$bt\apksigner.bat" @('verify','--verbose',"$OutputDirectory\MangaLenta-$version.apk")
