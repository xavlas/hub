<#import "../common/money.ftl" as money>
<table class="lines">
  <#list order.lines as line>
    <tr>
      <td>${line.label}</td>
      <td><@money.amount value=line.amount/></td>
      <td><a href="order.do?task=edit&id=${order.id}">Edit</a></td>
    </tr>
  </#list>
</table>
