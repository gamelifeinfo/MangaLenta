param(
    [Parameter(Mandatory)][string]$Cache,
    [Parameter(Mandatory)][string]$Jdk,
    [Parameter(Mandatory)][string]$AndroidJar
)

$ErrorActionPreference = 'Stop'
$mihonRevision = '661483bf6cfda5d9c9f3c09cf1cdccd8a7d45847'
$kotlinVersion = '2.4.0'
$serializationVersion = '1.13.0'
$central = 'https://repo.maven.apache.org/maven2'
$google = 'https://dl.google.com/dl/android/maven2'
$downloads = Join-Path $Cache 'downloads'
New-Item -ItemType Directory -Force $downloads | Out-Null

function Fetch([string]$Url, [string]$Name) {
    $target = Join-Path $downloads $Name
    if (!(Test-Path -LiteralPath $target)) {
        $temporary = "$target.partial"
        try {
            Invoke-WebRequest -Uri $Url -OutFile $temporary -TimeoutSec 120
            if ((Get-Item -LiteralPath $temporary).Length -eq 0) { throw "Empty download: $Url" }
            Move-Item -LiteralPath $temporary -Destination $target -Force
        } finally {
            if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
        }
    }
    $target
}

function Maven([string]$Coordinates, [string]$Repository = $central, [string]$Kind = 'jar') {
    $group, $artifact, $version = $Coordinates.Split(':')
    $filename = "$artifact-$version.$Kind"
    Fetch "$Repository/$($group.Replace('.','/'))/$artifact/$version/$filename" $filename
}

$runtime = @(
    Maven "org.jetbrains.kotlin:kotlin-stdlib:$kotlinVersion"
    Maven "org.jetbrains.kotlin:kotlin-reflect:$kotlinVersion"
    Maven 'org.jetbrains:annotations:26.0.2'
    Maven 'org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm:1.11.0'
    Maven 'org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0'
    Maven "org.jetbrains.kotlinx:kotlinx-serialization-core-jvm:$serializationVersion"
    Maven "org.jetbrains.kotlinx:kotlinx-serialization-json-jvm:$serializationVersion"
    Maven "org.jetbrains.kotlinx:kotlinx-serialization-json-okio-jvm:$serializationVersion"
    Maven "org.jetbrains.kotlinx:kotlinx-serialization-protobuf-jvm:$serializationVersion"
    Maven 'com.squareup.okhttp3:okhttp-jvm:5.5.1'
    Maven 'com.squareup.okhttp3:okhttp-brotli:5.5.1'
    Maven 'com.squareup.okhttp3:okhttp-zstd:5.5.1'
    Maven 'com.squareup.okio:okio-jvm:3.18.2'
    Maven 'org.brotli:dec:0.1.2'
    Maven 'uy.kohesive.injekt:injekt-core:1.16.1'
    Maven 'uy.kohesive.injekt:injekt-api:1.16.1'
    Maven 'io.reactivex:rxjava:1.3.8'
    Maven 'org.jsoup:jsoup:1.24.1'
    Maven 'androidx.compose.runtime:runtime-annotation-jvm:1.10.0' $google
)
$compiler = @(
    Maven "org.jetbrains.kotlin:kotlin-compiler-embeddable:$kotlinVersion"
    Maven "org.jetbrains.kotlin:kotlin-build-tools-api:$kotlinVersion"
    Maven "org.jetbrains.kotlin:kotlin-script-runtime:$kotlinVersion"
    Maven "org.jetbrains.kotlin:kotlin-daemon-embeddable:$kotlinVersion"
    Maven 'org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm:1.8.0'
) + @($runtime[0], $runtime[1], $runtime[2])
$plugin = Maven "org.jetbrains.kotlin:kotlin-serialization-compiler-plugin-embeddable:$kotlinVersion"
$dexCompiler = Maven 'com.android.tools:r8:9.5.34' $google

Add-Type -AssemblyName System.IO.Compression.FileSystem
function AarClasses([string]$Path) {
    $jar = Join-Path $downloads ([IO.Path]::GetFileNameWithoutExtension($Path) + '-classes.jar')
    if (!(Test-Path -LiteralPath $jar)) {
        $archive = [IO.Compression.ZipFile]::OpenRead($Path)
        try { [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry('classes.jar'), $jar, $true) }
        finally { $archive.Dispose() }
    }
    $jar
}
$preferenceAar = Maven 'androidx.preference:preference:1.2.1' $google 'aar'
$zstdAar = Maven 'com.squareup.zstd:zstd-kmp-android:0.4.0' $central 'aar'
$zstdOkioAar = Maven 'com.squareup.zstd:zstd-kmp-okio-android:0.4.0' $central 'aar'
$runtime += @($preferenceAar, $zstdAar, $zstdOkioAar) | ForEach-Object { AarClasses $_ }

$zip = Fetch "https://codeload.github.com/mihonapp/mihon/zip/$mihonRevision" "mihon-$mihonRevision.zip"
$upstream = Join-Path $Cache "mihon-$mihonRevision"
$license = Join-Path $upstream 'LICENSE'
$core = @(
    'network/AndroidCookieJar.kt', 'network/HttpException.kt',
    'network/OkHttpExtensions.kt', 'network/ProgressListener.kt', 'network/ProgressResponseBody.kt',
    'network/Requests.kt', 'network/interceptor/RateLimitInterceptor.kt', 'network/interceptor/SpecificHostRateLimitInterceptor.kt',
    'network/interceptor/UncaughtExceptionInterceptor.kt', 'network/interceptor/UserAgentInterceptor.kt'
) | ForEach-Object { "core/common/src/main/kotlin/eu/kanade/tachiyomi/$_" }
$core += 'core/common/src/main/kotlin/tachiyomi/core/common/util/lang/RxCoroutineBridge.kt'
$missing = $core | Where-Object { !(Test-Path -LiteralPath (Join-Path $upstream $_)) }
if (!(Test-Path -LiteralPath $license) -or $missing) {
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        foreach ($entry in $archive.Entries) {
            if (!$entry.Name) { continue }
            $relative = $entry.FullName.Substring($entry.FullName.IndexOf('/') + 1)
            if ($relative -eq 'LICENSE' -or
                ($relative.StartsWith('source-api/src/main/kotlin/') -and $relative.EndsWith('.kt')) -or
                $relative -in $core) {
                $target = Join-Path $upstream $relative
                New-Item -ItemType Directory -Force (Split-Path -Parent $target) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
            }
        }
    } finally { $archive.Dispose() }
}

$hostJar = Join-Path $Cache 'mangalenta-mihon-host.jar'
$inputs = @(Get-ChildItem -LiteralPath $upstream,(Join-Path $PSScriptRoot 'mihon') -Filter '*.kt' -Recurse -File |
    Where-Object { $_.Name -ne 'JavaScriptEngine.kt' -or $_.DirectoryName -eq (Join-Path $PSScriptRoot 'mihon') })
$compileClasspath = (@($AndroidJar) + $runtime) -join [IO.Path]::PathSeparator
$arguments = @('-Dfile.encoding=UTF-8', '-cp', ($compiler -join [IO.Path]::PathSeparator),
    'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect', '-jvm-target', '1.8',
    '-opt-in=kotlinx.serialization.ExperimentalSerializationApi', '-Xreturn-value-checker=check', "-Xplugin=$plugin",
    '-classpath', $compileClasspath, '-d', $hostJar) + @($inputs.FullName)
& "$Jdk/bin/java.exe" @arguments | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Не удалось скомпилировать рантайм расширений Mihon.' }

[pscustomobject]@{ Jars = @($hostJar) + $runtime; License = $license; DexCompiler = $dexCompiler; NativeArchive = $zstdAar }
