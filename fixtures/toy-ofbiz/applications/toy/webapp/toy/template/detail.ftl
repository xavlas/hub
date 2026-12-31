<div class="screenlet toy-detail">
  <h1>Toy detail</h1>
  <form name="UpdateToy" method="post" action="<@ofbizUrl>updateToy</@ofbizUrl>">
    <input type="hidden" name="toyId" value="${toyId!}"/>
    <input type="text" name="toyName"/>
  </form>
  <a href="<@ofbizUrl>findToys?toyId=${toyId}</@ofbizUrl>">back</a>
  <a href="<@ofbizUrl controlPath="/other/control">viewThing</@ofbizUrl>">other</a>
  <a href="<@ofbizUrl>${dynamicRequest}</@ofbizUrl>">dynamic</a>
  <#include "component://toy/webapp/toy/template/footer.ftl"/>
  <#include "component://toy/webapp/toy/template/missing.ftl"/>
</div>
