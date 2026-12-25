@echo off
chcp 65001 >nul
rem Gera o SkalaData.apk de novo. Antes, aumente versionCode e versionName no build.gradle.
cd /d "%~dp0"
if not exist chave\chave.properties ( echo Falta a pasta "chave". Sem ela o APK novo nao atualiza o app ja instalado. & pause & exit /b 1 )
if not defined JAVA_HOME set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "SKALA_BUILD=%TEMP%\skaladata-build"
set "GRADLE="
for /d %%d in ("%USERPROFILE%\.gradle\wrapper\dists\gradle-9.6.0-bin\*") do set "GRADLE=%%d\gradle-9.6.0\bin\gradle.bat"
if not defined GRADLE ( echo Nao achei o Gradle 9.6.0. Abra esta pasta no Android Studio para ele baixar. & pause & exit /b 1 )
call "%GRADLE%" --no-daemon --project-cache-dir "%SKALA_BUILD%\cache" assembleRelease
if errorlevel 1 ( echo Nao gerou. & pause & exit /b 1 )
copy /y "%SKALA_BUILD%\outputs\apk\release\SkalaData-release.apk" SkalaData.apk >nul
call "%ANDROID_HOME%\build-tools\36.0.0\apksigner.bat" verify SkalaData.apk && echo Pronto: SkalaData.apk assinado e conferido.
pause
