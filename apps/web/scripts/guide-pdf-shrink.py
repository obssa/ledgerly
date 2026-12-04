"""The user guide's PDF made smaller: each screenshot stored as an image of 256 colours (CI workflow "guide").

Chromium embeds every screenshot as a full-colour image, whatever the PNG was, so the printed guide came to about
22 MB. Screenshots of the app use few colours: stored as indexed colour they look the same at about half the size.
Text, links, bookmarks and tags are left as they are.

    python scripts/guide-pdf-shrink.py guide/evenbooks-user-guide.pdf

Needs PyMuPDF and Pillow (pip install pymupdf==1.28.2 pillow==12.2.0). The file is replaced only when it gets smaller.
"""
import os
import sys
import zlib

import pymupdf
from PIL import Image


def shrink(path: str) -> None:
    doc = pymupdf.open(path)
    seen: set[int] = set()
    for page in doc:
        for img in page.get_images(full=True):
            xref = img[0]
            if xref in seen:
                continue
            seen.add(xref)
            pix = pymupdf.Pixmap(doc, xref)
            if pix.alpha or pix.n != 3:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            rgb = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            indexed = rgb.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
            palette = (indexed.getpalette() or [])[:768]
            doc.update_stream(xref, zlib.compress(indexed.tobytes(), 9), compress=False)
            doc.xref_set_key(xref, "Filter", "/FlateDecode")
            doc.xref_set_key(xref, "DecodeParms", "null")
            doc.xref_set_key(xref, "BitsPerComponent", "8")
            doc.xref_set_key(xref, "ColorSpace", "[/Indexed /DeviceRGB %d <%s>]" % (len(palette) // 3 - 1, bytes(palette).hex()))
            doc.xref_set_key(xref, "SMask", "null")
    smaller = path + ".small"
    doc.save(smaller, garbage=4, deflate=True)
    doc.close()
    before, after = os.path.getsize(path), os.path.getsize(smaller)
    if after < before:
        os.replace(smaller, path)
    else:
        os.remove(smaller)
    print(f"{len(seen)} images: {before // 1024} KB -> {min(before, after) // 1024} KB")


if __name__ == "__main__":
    shrink(sys.argv[1])
