<#include "../common/money.ftl">
<html>
<head><title>Customer card</title></head>
<body>
  <h1>${customer.name}</h1>
  <p>Credit limit: <@amount value=customer.creditLimit/></p>
  <a href="${rc.contextPath}/customer.do?command=edit&id=${customer.id}">Edit</a>
  <form action="${rc.contextPath}/customers/${customer.id}/delete" method="post">
    <button type="submit">Delete</button>
  </form>
</body>
</html>
