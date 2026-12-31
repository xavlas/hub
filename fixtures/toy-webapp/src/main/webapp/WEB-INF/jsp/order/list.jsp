<%@ page contentType="text/html; charset=UTF-8" %>
<%@ page import="com.toyapp.service.OrderService, com.toyapp.util.Format" %>
<%@ taglib prefix="toy" uri="/WEB-INF/toy.tld" %>
<%@ include file="../common/header.jspf" %>
<html>
<head>
  <title>Open orders</title>
  <script src="${pageContext.request.contextPath}/js/jquery.js"></script><script src="${pageContext.request.contextPath}/js/orders.js?v=2"></script>
</head>
<body>
<%
  OrderService svc = new OrderService();
  java.util.List<com.toyapp.model.Order> orders = svc.findOpen();
%>
  <table>
<% for (com.toyapp.model.Order o : orders) { %>
    <tr>
      <td><a href="order.do?task=edit&id=<%= o.getId() %>">Edit</a></td>
      <td><a href="order.do?task=detail&id=${o.id}">Details</a></td>
      <td><%= Format.amount(o.getAmount()) %></td>
    </tr>
<% } %>
  </table>
  <toy:freemarker template="order/lines.ftl"/>
  <jsp:include page="summary.jsp"/>
  <span id="count"></span>
  <script>
    $.get("order.do?task=count", function (data) { $("#count").text(data.open); });
  </script>
<%@ include file="../common/footer.jspf" %>
</body>
</html>
