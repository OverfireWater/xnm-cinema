"""命令行封装：给 Node 的 /api/* 调用。"""
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xnm_api as X

def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "search"
    if cmd == "search":
        r = X.search(sys.argv[2])
    elif cmd == "list":
        r = X.video_list(int(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 1)
    elif cmd == "detail":
        r = X.video_detail(int(sys.argv[2]))
    elif cmd == "resolve":
        code = sys.argv[2] if len(sys.argv) > 2 else ""
        token = sys.argv[3] if len(sys.argv) > 3 else ""
        api = sys.argv[4] if len(sys.argv) > 4 else ""
        secret = (sys.argv[5] if len(sys.argv) > 5 else "1") not in ("0", "false", "False", "")
        try:
            r = {"url": X.resolve_play_url(token, code, api, secret, retries=20)}
        except Exception as e:
            r = {"error": str(e)}
    else:
        r = {}
    json.dump(r, sys.stdout, ensure_ascii=False)

main()
