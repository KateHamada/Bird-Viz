// photos.js: the author's own photographs, shown at the top of a species' hover tooltip.
// Loaded before sankey_render.js, which reads window.HC_PHOTOS when it builds a tooltip.
// To add a bird: put a JPEG cropped to the bird (4:3, about 560 x 420) in assets/photos/ and add one line to `files`.
window.HC_PHOTOS = (function () {
  const base = document.currentScript.src.replace(/[^/]*$/, '') + 'photos/';   // photos/ next to this file, wherever the page is embedded
  const files = {   // species key (the first column of names.csv) -> file
    Drepanis_coccinea: 'iiwi.jpg',
    Loxops_mana: 'alawi.jpg',
    Chlorodrepanis_virens: 'amakihi.jpg'   // the Hawaiʻi ʻamakihi; use another key if the photo shows another ʻamakihi
  };

  // Fetch the pictures once the page has loaded, so the first hover does not wait for the network.
  window.addEventListener('load', function () {
    Object.keys(files).forEach(function (key) { new Image().src = base + files[key]; });
  });

  return { base: base, credit: 'Photo: Maximo Vicente', files: files };
})();
