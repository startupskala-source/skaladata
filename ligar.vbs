' Liga o SkalaData sem abrir janela. Com a palavra abrir, mostra o sistema na tela.
Set s = CreateObject("WScript.Shell"): Set f = CreateObject("Scripting.FileSystemObject")
pasta = f.GetParentFolderName(WScript.ScriptFullName): s.CurrentDirectory = pasta
s.Run "cmd /c node --no-warnings vigia.mjs", 0, False
If WScript.Arguments.Count > 0 Then
  pronto = False
  For i = 1 To 40
    On Error Resume Next
    Set h = CreateObject("MSXML2.ServerXMLHTTP.6.0"): h.setTimeouts 500, 500, 1500, 1500
    h.Open "GET", "http://127.0.0.1:4390/", False: h.Send
    If Err.Number = 0 Then If h.Status = 200 Then pronto = True
    Err.Clear: On Error GoTo 0
    If pronto Then Exit For
    WScript.Sleep 500
  Next
  If pronto Then
    edge = s.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
    If f.FileExists(edge) Then s.Run """" & edge & """ --app=http://localhost:4390" Else s.Run "http://localhost:4390"
  Else
    MsgBox "O SkalaData nao ligou. Mande para o Claude o arquivo data\skaladata.log.", 48, "SkalaData"
  End If
End If
