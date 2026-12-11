# Daily report font

NotoSans-Regular.ttf is bundled so server-rendered report images do not depend on installed system fonts.

Source: https://github.com/notofonts/noto-fonts/blob/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf

License: SIL Open Font License 1.1; see OFL.txt in this directory. Retain the font and license in deployments. The renderer resolves the asset relative to its module.

The daily PDF also bundles NotoSansTelugu-Regular.ttf and NotoSansDevanagari-Regular.ttf from the corresponding hinted/ttf directories in the same repository (OFL.txt), plus NotoSansCJKsc-Regular.otf from https://github.com/notofonts/noto-cjk/tree/main/Sans/OTF/SimplifiedChinese (OFL-CJK.txt).

Fonts are selected by grapheme coverage, allowing Latin and other supported scripts within the same name. PDF embeds only the glyphs used. Unsupported glyphs produce an explicit error instead of silently replacing names with boxes. PNG rendering continues to use its original font.
