<%@ page contentType="text/html; charset=ISO-8859-1" pageEncoding="ISO-8859-1" %>
<%@ page import="com.toyapp.util.*" %>
<%@ include file="../common/header.jspf" %>
<html>
<head><title>Edit an order</title></head>
<body>
<% if (request.getAttribute("order") == null) { %>
  <jsp:forward page="/WEB-INF/jsp/error.jsp"/>
<% } %>
  <p>Today: <%= Format.date(new java.util.Date()) %></p>
  <form id="orderForm" action="order.do" method="post">
    <input type="hidden" name="task" value="save"/>
    <label>Customer</label> <input type="text" name="customer"/>
    <label>Amount</label> <input type="text" name="amount"/>
    <label>Delivery note (café, crème, déjà vu)</label>
    <textarea name="note"></textarea>
    <select name="priority"><option>normal</option><option>urgent</option></select>
    <button type="submit">Save</button>
  </form>
<%@ include file="../common/footer.jspf" %>
</body>
</html>
