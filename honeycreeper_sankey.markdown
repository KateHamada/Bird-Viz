---
layout: default
title: Honeycreeper - sankey
---

{% include table-export.html %}
{% include quick-links.html %} 

<iframe
  id="hc-frame"
  src="{{ '/timeline/index.html?embed=1' | relative_url }}"
  title="Honeycreeper timeline"
  style="display:block; width:100%; height:calc(100vh - 120px); min-height:600px; border:0;"
  loading="lazy">
</iframe>
<script>
  // The page's text column is narrower than the chart needs: make the frame as wide as the window.
  (function () {
    var frame = document.getElementById('hc-frame');
    function fit() {
      frame.style.marginLeft = '0';
      frame.style.width = document.documentElement.clientWidth + 'px';
      frame.style.marginLeft = -frame.getBoundingClientRect().left + 'px';
    }
    fit();
    window.addEventListener('resize', fit);
  })();
</script>