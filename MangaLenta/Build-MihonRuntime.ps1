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

# Everything below ends up in the APK or compiles it, so each download must match the hash checked
# against the checksums Maven Central / Google Maven publish. Bumping a version means adding its hash here.
$pins = @{
    'kotlin-stdlib-2.4.0.jar'='ccb14ff83fabcb11458b798dbc9824748ccdffeec79c9aba789e6ed1cda86b1c'
    'kotlin-reflect-2.4.0.jar'='f0d8e8908624eb4478bb131e9f887366680d2e239741195e548fa5c906963b90'
    'annotations-26.0.2.jar'='2037be378980d3ba9333e97955f3b2cde392aa124d04ca73ce2eee6657199297'
    'kotlinx-coroutines-core-jvm-1.11.0.jar'='d1d75aa01dffbb4d1c520e67e4c4e7f5f6174718e7cb4632412503f2f0e604fa'
    'kotlinx-coroutines-android-1.11.0.jar'='c2cb206d27017c7d1bf5ff179787397543d13748dbabb0d7237e1585e0b29044'
    'kotlinx-serialization-core-jvm-1.13.0.jar'='db2eb98f585a408970ce726af9dfbaccbdfe5df498ccd9dba9918d208974302d'
    'kotlinx-serialization-json-jvm-1.13.0.jar'='389b0dd9b4b952db889c160a2478b1cbe54680804f5315756108389dbe9df251'
    'kotlinx-serialization-json-okio-jvm-1.13.0.jar'='75a7d3e0568f37bb238f5d8484329815983de706321779af5ae08052212c0c6c'
    'kotlinx-serialization-protobuf-jvm-1.13.0.jar'='1838a9b297885bb9fe494ab517238556ac4bbf24a4dd1486f04793b07eae78d3'
    'okhttp-jvm-5.5.1.jar'='4039527bd1f2e40b66e20b0e52c689cf56074b938ea02678141495f5160f1047'
    'okhttp-brotli-5.5.1.jar'='d3e69e08e478d99e070895f1960f3f05689b62a53a4ff9b92d9902c58da22dd2'
    'okhttp-zstd-5.5.1.jar'='dea56ed3d4320219d0086cd0ea0e2d240b81c0d8be8a4f0c8683afe722389bca'
    'okio-jvm-3.18.2.jar'='681fed549d1d2c63710f42c9eab433d642c71af778babd67035c50f8c425aaff'
    'dec-0.1.2.jar'='615c0c3efef990d77831104475fba6a1f7971388691d4bad1471ad84101f6d52'
    'injekt-core-1.16.1.jar'='dc7ac7533550a88c86519d1554f62083ab56e9ae5e56e0c4f200d41416962217'
    'injekt-api-1.16.1.jar'='ebdc6f061ca873b2440f9eef4d27c809bd66df77232afa4514f7c0ccfb4c78e4'
    'rxjava-1.3.8.jar'='387df880f226b01cea4b1026d96d34e1da27d5801562742cfce0413c21ef7690'
    'jsoup-1.24.1.jar'='fabbb4aaf7fb5340aed0613826ecd110427999d765d8e0367cedde2950d7097c'
    'runtime-annotation-jvm-1.10.0.jar'='f89dda8bcd73876d0fc16568844b2bd79443ee7ca62810874d25c7dcaa394bd6'
    'kotlin-compiler-embeddable-2.4.0.jar'='c2b25e8c1c93ec416ba4327f5e31eaec0f0c8847241b9353e294b8db9dce564f'
    'kotlin-build-tools-api-2.4.0.jar'='66917335497f9ab75a36c34b3d90bad2bc8dc256c34b2413ecd0c9467fcf597d'
    'kotlin-script-runtime-2.4.0.jar'='196e8ecbf63daf477e34e67c2f871ee232ae7bf8b377432d876d1bbf9d273de3'
    'kotlin-daemon-embeddable-2.4.0.jar'='383093af5e078435b60043d19bfa83eb6191be0f4d13a28fb1c8a0f3ab24fe66'
    'kotlinx-coroutines-core-jvm-1.8.0.jar'='9860906a1937490bf5f3b06d2f0e10ef451e65b95b269f22daf68a3d1f5065c5'
    'kotlin-serialization-compiler-plugin-embeddable-2.4.0.jar'='272d419cb12e9a8aba4e6fa7a76bfc486f97dc0f79a32ef1397b1f175bc35c50'
    'r8-9.5.34.jar'='4707833a0187bc2715a0f7da0193954a27e411bfdf2f4ebdd320d35fdb630a35'
    'preference-1.2.1.aar'='40ca8adfdb7effb61facb39bd9ca2e2f3a40d106743b0cd6dc9e21e8bedd4f85'
    'zstd-kmp-android-0.4.0.aar'='2778570454ae78026df42ace7168b8a6500f2521a5d497f2ab2fc0f804247826'
    'zstd-kmp-okio-android-0.4.0.aar'='8461ece75b646bfe30f6f53a559c2eac82f745f3575d76648386182ffa7c873d'
    'mihon-661483bf6cfda5d9c9f3c09cf1cdccd8a7d45847.zip'='c55ed56acb286dbd89e110d9798f397e0baeac2d0b94263342401fa80f8afda4'
}
function Verify([string]$Path, [string]$Name) {
    if (!$pins.ContainsKey($Name)) { throw "Нет SHA-256 для ${Name}: добавь его в `$pins" }
    $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $pins[$Name]) { throw "SHA-256 не совпадает для ${Name}: $actual" }
}

function Fetch([string]$Url, [string]$Name) {
    $target = Join-Path $downloads $Name
    if (!(Test-Path -LiteralPath $target)) {
        $temporary = "$target.partial"
        try {
            Invoke-WebRequest -Uri $Url -OutFile $temporary -TimeoutSec 120
            Verify $temporary $Name
            Move-Item -LiteralPath $temporary -Destination $target -Force
        } finally {
            if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
        }
    } else { Verify $target $Name }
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
