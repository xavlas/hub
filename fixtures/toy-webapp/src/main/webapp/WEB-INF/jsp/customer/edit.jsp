<%@ page contentType="text/html; charset=UTF-8" %>
<jsp:useBean id="customer" class="com.toyapp.model.Customer" scope="request"/>
<html>
<head><title>Edit a customer</title></head>
<body>
  <h1><%= customer.getName() %></h1>
  <form name="customerForm" action="customer.do" method="POST">
    <input type="hidden" name="command" value="save"/>
    <input type="hidden" name="id" value="<%= customer.getId() %>"/>
    <input type="text" name="name"/>
    <button type="submit">Save</button>
  </form>
  <form name="deleteForm" action="customers/<%= customer.getId() %>/delete" method="post">
    <button type="submit">Delete</button>
  </form>
</body>
</html>
