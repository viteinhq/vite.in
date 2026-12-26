# Fonts for the pictures in chats

Three fixed cuts of the fonts that the invitations use. The server turns the title and the date of an
invitation into outlines with them, see `preview-text.ts`. No browser loads these files.

| File | Cut | Source |
| --- | --- | --- |
| `archivo-900-78.ttf` | Archivo 2.001, weight 900, width 78 | `ofl/archivo/Archivo[wdth,wght].ttf` |
| `bricolage-grotesque-800.ttf` | Bricolage Grotesque 1.001, weight 800, optical size 14, width 100 | `ofl/bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf` |
| `bodoni-moda-italic-500.ttf` | Bodoni Moda Italic 2.005, weight 500, optical size 28 | `ofl/bodonimoda/BodoniModa-Italic[opsz,wght].ttf` |

All of them are licensed under the SIL Open Font License 1.1. The texts stand in the files
`*-OFL.txt`, and none of them reserves a font name. The sources come from
<https://github.com/google/fonts>, commit `d50d12f162efc7bde4ce60f64b03949c56c9f317`.

They were made with fonttools 4.69.1, here for Archivo with `wght=900 wdth=78`, for Bricolage
Grotesque with `wght=800 opsz=14 wdth=100` and for Bodoni Moda with `wght=500 opsz=28`:

```sh
fonttools varLib.instancer 'Archivo[wdth,wght].ttf' wght=900 wdth=78 --static --output cut.ttf
fonttools subset cut.ttf --unicodes='*' --no-hinting --drop-tables+=STAT,DSIG,gasp,meta \
  --layout-features=kern,mark,mkmk,ccmp,locl,liga --name-IDs=0,1,2,3,4,5,6,13,14 \
  --output-file=archivo-900-78.ttf
```

All characters of the sources stay. Only hinting and features that the pictures do not need are gone.
