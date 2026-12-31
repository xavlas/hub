<%@ page contentType="text/html; charset=UTF-8" %>
<%@ taglib prefix="c" uri="http://java.sun.com/jsp/jstl/core" %>
<%@ include file="../common/header.jspf" %>
<html>
<head><title>Customers</title></head>
<body>
<% CustomerHelper.decorate(request); %>
  <form action="${pageContext.request.contextPath}/customers/search" method="get">
    <input type="text" name="q"/>
  </form>
  <c:forEach var="c" items="${customers}">
    <div>
      <a href="customer.do?command=edit&id=${c.id}">${c.name}</a>
      <customer-badge name="${c.name}"></customer-badge>
      <button onclick="loadCard('${c.id}')">Card</button>
    </div>
  </c:forEach>
  <script>
    function loadCard(id) {
      fetch("/api/customers/" + id).then(function (r) { return r.json(); });
    }
  </script>
<%@ include file="../common/footer.jspf" %>
</body>
</html>
