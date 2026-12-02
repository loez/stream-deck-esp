#!/usr/bin/env python3
"""Gera include/logo.h: logo do projeto 128x128 RGB565 (little-endian) sobre o fundo da tela, para a tela de espera.
Uso: python3 tools/gen_logo.py"""
import os
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); N = 128
src = Image.open(os.path.join(HERE, '..', 'app', 'build', 'icon.png')).convert('RGBA').crop((100, 100, 924, 924)).resize((N, N), Image.LANCZOS)
bg = Image.new('RGBA', (N, N), (0x0B, 0x0B, 0x0D, 255)); bg.alpha_composite(src)
out = bytearray()
for r, g, b, _ in bg.getdata():
    v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3); out += bytes((v & 255, v >> 8))
with open(os.path.join(HERE, '..', 'include', 'logo.h'), 'w') as f:
    f.write('// gerado por tools/gen_logo.py: logo %dx%d RGB565 (little-endian)\n#pragma once\n#include <stdint.h>\n#define LOGO_W %d\n#define LOGO_H %d\n' % (N, N, N, N))
    f.write('static const uint8_t logo_img[] __attribute__((aligned(4))) = {' + ','.join(map(str, out)) + '};\n')
