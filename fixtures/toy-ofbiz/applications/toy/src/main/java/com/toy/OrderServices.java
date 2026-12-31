package com.toy;

import java.util.List;
import java.util.Map;

import org.apache.ofbiz.base.util.UtilMisc;
import org.apache.ofbiz.entity.Delegator;
import org.apache.ofbiz.entity.GenericEntityException;
import org.apache.ofbiz.entity.GenericValue;
import org.apache.ofbiz.entity.condition.EntityCondition;
import org.apache.ofbiz.entity.util.EntityQuery;
import org.apache.ofbiz.service.DispatchContext;
import org.apache.ofbiz.service.ServiceUtil;

/**
 * Order services of the toy component. A comment that names an entity, such as
 * EntityQuery.use(delegator).from("OrderCommentOnly").queryList(), is not an access.
 */
public final class OrderServices {

    private OrderServices() {
    }

    public static Map<String, Object> getOrder(DispatchContext dctx, Map<String, ? extends Object> context) {
        Delegator delegator = dctx.getDelegator();
        String orderId = (String) context.get("orderId");
        Map<String, Object> result = ServiceUtil.returnSuccess();
        try {
            GenericValue order = EntityQuery.use(delegator).from("OrderHeader").where("orderId", orderId).queryOne();
            List<GenericValue> items = delegator.findList("OrderItem", EntityCondition.makeCondition("orderId", orderId),
                    null, UtilMisc.toList("orderItemSeqId"), null, false);
            result.put("order", order);
            result.put("items", items);
        } catch (GenericEntityException e) {
            return ServiceUtil.returnError(e.getMessage());
        }
        return result;
    }

    public static Map<String, Object> addOrderNote(DispatchContext dctx, Map<String, ? extends Object> context) {
        Delegator delegator = dctx.getDelegator();
        GenericValue note = delegator.makeValue("OrderNote", "orderId", context.get("orderId"), "noteInfo", context.get("noteInfo"));
        try {
            delegator.create(note);
        } catch (GenericEntityException e) {
            return ServiceUtil.returnError(e.getMessage());
        }
        return ServiceUtil.returnSuccess();
    }

    public static Map<String, Object> checkLegacyFlag(DispatchContext dctx, Map<String, ? extends Object> context) {
        Delegator delegator = dctx.getDelegator();
        try {
            GenericValue flag = EntityQuery.use(delegator)
                    .from("LegacyOrderFlag")
                    .where("orderId", context.get("orderId"))
                    .queryFirst();
            return ServiceUtil.returnSuccess(flag == null ? "none" : "flagged");
        } catch (GenericEntityException e) {
            return ServiceUtil.returnError(e.getMessage());
        }
    }
}
