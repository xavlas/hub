// Orders list page: counter refresh, edit link, customer lookup. Included by WEB-INF/jsp/order/list.jsp.
var ctx = window.APP_CONTEXT || "";
var SEARCH_URL = "/customers/search?q=";
var NOT_A_URL = "/g";

// An old endpoint, "/order.do?task=removed", is no longer called.
function refresh(task) {
  $.get(ctx + "/order.do?task=" + task);
}

function openEdit(id) {
  window.location = "/order.do?task=edit&id=" + id;
}

function loadCustomer(id) {
  return $.getJSON("/customers/" + id);
}

function removeCustomer(id) {
  $.post("/customers/" + id + "/delete");
}

function countOpen() {
  $.get("/order.do?task=count", function (d) {
    $("#count").text(d.open);
  });
}
