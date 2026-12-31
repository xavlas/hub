<%@ page contentType="text/html; charset=UTF-8" %>
<%@ page import="com.toyapp.service.InvoiceService" %>
<%@ taglib prefix="toy" uri="/WEB-INF/toy.tld" %>
<html>
<head><title>Invoice</title></head>
<body>
<% InvoiceService invoices = new InvoiceService(); %>
  <p>Total: <%= invoices.totalText((com.toyapp.model.Invoice) request.getAttribute("invoice")) %></p>
  <toy:velocity template="invoice/layout.vt"/>
  <button onclick="window.open('https://billing.example.com/print?id=${invoice.order.id}')">Print at billing</button>
</body>
</html>
