$ErrorActionPreference = 'Continue'
Set-Location 'C:\Users\user\ima-club'
Remove-Item tsc.txt, push.txt, done.txt -ErrorAction SilentlyContinue
cmd /c "npx.cmd tsc --noEmit > tsc.txt 2>&1 && npx.cmd eslint app utils >> tsc.txt 2>&1 && echo OK >> tsc.txt"
$gate = Select-String -Path tsc.txt -Pattern '^OK\s*$' -Quiet
if ($gate) {
  Set-Content msg.txt 'chore(seed): script y datos de prueba completos para flujo THE TRIBE' -Encoding ascii
  cmd /c "git add . && git commit -F msg.txt > push.txt 2>&1 && git push >> push.txt 2>&1"
  Remove-Item msg.txt -ErrorAction SilentlyContinue
} else {
  Set-Content push.txt 'GATE FAILED: no se hizo commit' -Encoding ascii
}
Set-Content done.txt 'done' -Encoding ascii
