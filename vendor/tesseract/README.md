# Tesseract.js, for reading tracklists from photos

Loaded only when you tap **Read from photos** in Settings → DJs you follow (js/ocr.js). Everything runs
on the phone; nothing is sent anywhere.

- `tesseract.esm.min.js`, `worker.min.js`: [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 (Apache-2.0, `LICENSE-tesseract.js.md`)
- `tesseract-core-simd-lstm.*`, `tesseract-core-lstm.*`: [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 6.1.2 (Apache-2.0, `LICENSE-tesseract.js-core`); the SIMD build for phones that can run it, the other for those that can't
- `eng.traineddata.gz`: English model, `4.0.0_best_int` from [@tesseract.js-data/eng](https://www.npmjs.com/package/@tesseract.js-data/eng) 1.0.0, built from [tessdata_best](https://github.com/tesseract-ocr/tessdata_best) (Apache-2.0)

The `sourceMappingURL` lines were removed from the two .min.js files, as the maps aren't included.
