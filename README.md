<img width="1672" height="941" alt="МангаЛента — стильная читалка манги" src="https://github.com/user-attachments/assets/4eb16d7d-597a-43ab-b6eb-2d3c34ecf9ac" />
# МангаЛента

Читалка манги, манхвы и маньхуа для Android 8 и новее. Ищет по нескольким каталогам, показывает доступные главы и сохраняет историю и закладки на устройстве. APK для установки находится в [Releases](https://github.com/gamelifeinfo/MangaLenta/releases).

## Сборка на Windows

Понадобятся PowerShell, JDK 17, Android SDK Platform 35 и Build Tools 35.0.0. Укажите пути к ним в переменных JAVA_HOME и ANDROID_HOME. Для локальной сборки создайте свой ключ вне репозитория. Пароль ключа и хранилища должен совпадать.

~~~powershell
$keyPath = Join-Path $HOME 'mangalenta-dev.p12'
& "$env:JAVA_HOME/bin/keytool.exe" -genkeypair -storetype PKCS12 -keystore $keyPath -alias dev -keyalg RSA -keysize 2048 -validity 3650
$credential = Get-Credential -UserName dev -Message 'Введите пароль своего хранилища'
$env:MANGALENTA_SIGNING_PASSWORD = $credential.GetNetworkCredential().Password
try { ./MangaLenta/Build.ps1 -SigningKey $keyPath } finally { Remove-Item Env:MANGALENTA_SIGNING_PASSWORD }
~~~

APK появится в MangaLenta/build. Для самостоятельной сборки с собственным ключом используйте отдельное устройство или эмулятор. Обновления установленной официальной сборки требуют подписи разработчика.

## Что изменилось в 1.0.3

Из карточки, открытой в «Что почитать», можно вернуться к тем же результатам и месту прокрутки. Свечение кнопки поддержки стало мягче. При наличии нового стабильного релиза читалка скачивает APK, показывает прогресс и проверяет размер, SHA-256, имя пакета, версию и подпись. Установку подтверждает пользователь в системном установщике Android.

## Лицензия

Авторский исходный код распространяется по MIT (см. LICENSE). Обложки, материалы манги и товарные знаки сторонних каталогов принадлежат их правообладателям и не лицензируются этим проектом.
