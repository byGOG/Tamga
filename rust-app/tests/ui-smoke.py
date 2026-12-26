"""Run after npm run build. Fixtures are kept outside the production bundle."""
import http.server, pathlib, shutil, subprocess, tempfile, threading, functools, re
root = pathlib.Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    target = pathlib.Path(tmp) / "site"
    shutil.copytree(root / "dist", target)
    shutil.copyfile(root.parent / "catalog.json", target / "fixture.json")
    html = (target / "index.html").read_text()
    tags = re.findall(r'<script[^>]+src=[^>]+></script>|<link[^>]+stylesheet[^>]+>', html)
    page = (root / "tests/ui-smoke.html").read_text().replace("<!-- assets -->", "\n".join(tags))
    (target / "index.html").write_text(page)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(target))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        for size in ("780,600","1100,800","1366,768"):
            result = subprocess.run(["google-chrome","--headless","--disable-gpu","--no-first-run",
                "--user-data-dir="+tmp+"/profile"+size,"--window-size="+size,"--virtual-time-budget=9000",
                "--dump-dom",f"http://127.0.0.1:{server.server_port}/"],capture_output=True,text=True,timeout=45,check=True)
            if '<body data-result="pass"' not in result.stdout:
                raise RuntimeError(size+" "+result.stdout[:500]+result.stderr[-500:])
            print(size,"OK")
        server.shutdown()
