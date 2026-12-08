import json, sys
def read(p):
    raw = open(p, encoding='utf-8', errors='replace').read()
    for i, ch in enumerate(raw):
        if ch in '[{':
            try: return json.loads(raw[i:])
            except Exception: 
                try: return json.loads(raw[i:raw.rindex(']')+1])
                except Exception: return []
    return []
for f in sys.argv[1:]:
    items = read(f)
    if isinstance(items, dict): items = items.get('data') or items.get('results') or []
    print(f'== {f} ({len(items)})')
    for it in items:
        print(f"- {it.get('name','')[:75]} | {it.get('url','')[:95]}")
        print(f"    {it.get('snippet','')[:150]}")
