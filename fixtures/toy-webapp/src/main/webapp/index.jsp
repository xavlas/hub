<%@ page contentType="text/html; charset=UTF-8" %>
<%@ include file="/WEB-INF/jsp/common/header.jspf" %>
<html>
<head><title>Toyapp home</title></head>
<body>
  <h1>Welcome</h1>
  <ul>
    <li><a href="order.do?task=list">Open orders</a></li>
    <li><a href="customer.do">Customers</a></li>
    <li><a href="home?action=help">Help</a></li>
  </ul>
  <form name="quickSearch" action="customers/search" method="get">
    <input type="text" name="q"/>
    <button type="submit">Search</button>
  </form>
<%@ include file="/WEB-INF/jsp/common/footer.jspf" %>
</body>
</html>
