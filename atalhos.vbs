' Cria o atalho do SkalaData na area de trabalho e faz ligar junto com o Windows. Para desfazer: cscript atalhos.vbs tirar
Set s = CreateObject("WScript.Shell"): Set f = CreateObject("Scripting.FileSystemObject")
pasta = f.GetParentFolderName(WScript.ScriptFullName)
mesa = s.SpecialFolders("Desktop") & "\SkalaData.lnk": inicio = s.SpecialFolders("Startup") & "\SkalaData.lnk"
If WScript.Arguments.Count > 0 Then
  If f.FileExists(mesa) Then f.DeleteFile mesa
  If f.FileExists(inicio) Then f.DeleteFile inicio
  WScript.Echo "Atalhos removidos.": WScript.Quit
End If
Criar mesa, """" & pasta & "\ligar.vbs"" abrir"
Criar inicio, """" & pasta & "\ligar.vbs"""
Sub Criar(onde, args)
  Set a = s.CreateShortcut(onde): a.TargetPath = s.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe": a.Arguments = args
  a.WorkingDirectory = pasta: a.IconLocation = pasta & "\marca\skaladata.ico": a.Description = "SkalaData": a.Save
  WScript.Echo "Criado: " & onde
End Sub
