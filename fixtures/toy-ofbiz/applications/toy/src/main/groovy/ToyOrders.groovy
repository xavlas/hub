// Screen script of the toy component: the orders waiting for approval.
import org.apache.ofbiz.entity.condition.EntityCondition

waitingApproval = from('OrderHeader').where('statusId', 'ORDER_CREATED').orderBy('orderDate').queryList()
context.waitingCount = waitingApproval.size()
