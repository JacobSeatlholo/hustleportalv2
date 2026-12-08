#!/usr/bin/env python3
"""Post-process the Founding 100 docx per toc.md:
1. Map each section's pgNumType format to its footer file (via footerReference rels).
2. Patch that footer's PAGE instrText with the explicit format switch (WPS compat).
3. Remove empty <w:pgNumType/> elements (cover section artifact).
"""
import re, shutil, sys, zipfile

DOC = "/home/z/my-project/download/Founding_100_Campaign_Plan.docx"
TMP = "/tmp/f100_docx_patch"

shutil.rmtree(TMP, ignore_errors=True)
with zipfile.ZipFile(DOC) as z:
    z.extractall(TMP)

doc_path = f"{TMP}/word/document.xml"
rels_path = f"{TMP}/word/_rels/document.xml.rels"
with open(doc_path, encoding="utf-8") as f:
    doc = f.read()
with open(rels_path, encoding="utf-8") as f:
    rels = f.read()

# rId -> footer file map
id2file = dict(re.findall(r'<Relationship[^>]*Id="([^"]+)"[^>]*Target="(footer\d+\.xml)"', rels))

# find sectPr blocks and their pgNumType fmt + footerReference
patch_plan = {}  # footer file -> switch
for sect in re.findall(r"<w:sectPr[^>]*>.*?</w:sectPr>", doc, re.S):
    fmt_m = re.search(r'<w:pgNumType[^>]*w:fmt="([^"]+)"', sect)
    ref_m = re.search(r'<w:footerReference[^>]*w:type="default"[^>]*r:id="([^"]+)"', sect)
    if fmt_m and ref_m and ref_m.group(1) in id2file:
        fmt = fmt_m.group(1)
        switch = "ROMAN" if "oman" in fmt else ("arabic" if fmt in ("decimal", "arabic") else None)
        if switch:
            patch_plan[id2file[ref_m.group(1)]] = switch
print("patch plan:", patch_plan)

for fname, switch in patch_plan.items():
    fp = f"{TMP}/word/{fname}"
    with open(fp, encoding="utf-8") as f:
        xml = f.read()
    new = re.sub(r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
                 rf"\1 PAGE \\* {switch} \\* MERGEFORMAT \2", xml)
    changed = new != xml
    with open(fp, "w", encoding="utf-8") as f:
        f.write(new)
    print(f"{fname}: instrText patched -> {switch} (changed={changed})")

# remove empty pgNumType artifacts
doc2 = doc.replace("<w:pgNumType/>", "")
if doc2 != doc:
    print("removed empty <w:pgNumType/> artifacts:", doc.count("<w:pgNumType/>"))
with open(doc_path, "w", encoding="utf-8") as f:
    f.write(doc2)

# rezip
out = shutil.make_archive("/tmp/f100_patched", "zip", TMP)
shutil.move(out, DOC)
print("repacked", DOC)
