<%@ page contentType="text/html; charset=UTF-8" %>
<html>
<head><title>Order details</title></head>
<body>
  <div id="app">
    <order-status :order-id="'${order.id}'"></order-status>
  </div>
  <button onclick="printIt('${order.id}')">Print</button>
  <button onclick="cancelIt('${order.id}')">Cancel</button>
  <script>
    var ctx = "${pageContext.request.contextPath}";
    function printIt(id) {
      location.href = ctx + "/order.do?task=print&id=" + id;
    }
    function cancelIt(id) {
      $.post("/ws/orders/" + id + "/cancel");
    }
  </script>
</body>
</html>
