Set shell = CreateObject("WScript.Shell")
shell.Run """" & Replace(WScript.ScriptFullName, "start.vbs", "start.bat") & """", 0, False
