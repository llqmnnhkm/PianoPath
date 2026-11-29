# Run test/test.html in a headless browser (Edge or Chrome) and print its PASS / FAIL lines.
#   python test/run.py          exit 0 if every test passed, 1 if not
#   python test/run.py --hook   for a Claude Code PostToolUse hook: reads the hook's JSON on stdin and runs only
#                               after a change to a .js file or the test page; on failure prints to stderr, exit 2
import json, os, re, shutil, subprocess, sys, tempfile, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BROWSERS = [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
            r'C:\Program Files\Google\Chrome\Application\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
    def end_headers(self):  # never let the browser reuse an old copy of a file: the test must see the latest edit
        self.send_header('Cache-Control', 'no-store'); super().end_headers()

def run_tests():
    browser = next((b for b in BROWSERS if os.path.exists(b)), None)
    if not browser: return None, 'no Edge or Chrome found to run the tests in'
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=REPO))  # port 0: any free port
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f'http://127.0.0.1:{server.server_address[1]}/test/test.html'
        profile = tempfile.mkdtemp(prefix='pianopath-test-')  # a fresh browser profile: nothing cached from an earlier run
        dom = subprocess.run([browser, '--headless=new', '--disable-gpu', '--no-first-run', f'--user-data-dir={profile}',
                              '--virtual-time-budget=10000', '--dump-dom', url], capture_output=True, text=True, timeout=90).stdout
    finally:
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    m = re.search(r'<pre id="out">(.*?)</pre>', dom, re.S)
    lines = [l for l in (m.group(1) if m else '').replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&').splitlines() if l.strip()]
    if not lines or lines == ['running…']: return None, 'the test page never finished (a script error stopped it?)'
    return lines, None

if __name__ == '__main__':
    hook = '--hook' in sys.argv
    if hook:
        try: path = (json.load(sys.stdin).get('tool_input') or {}).get('file_path') or ''
        except ValueError: path = ''
        path = os.path.abspath(path)
        inside = os.path.normcase(path).startswith(os.path.normcase(REPO + os.sep))
        if not inside or not (path.endswith('.js') or path.endswith(os.path.join('test', 'test.html'))): sys.exit(0)
    lines, problem = run_tests()
    failed = [l for l in lines or [] if not l.startswith('PASS')]
    if problem or failed:
        print('Browser tests failed: ' + (problem or '\n' + '\n'.join(failed)), file=sys.stderr if hook else sys.stdout)
        sys.exit(2 if hook else 1)
    if not hook: print(f'{len(lines)} tests passed')
