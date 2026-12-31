// No page includes this script: its URLs are counted, not attached to any page.
function ping() {
  $.get("/home?action=ping");
}
