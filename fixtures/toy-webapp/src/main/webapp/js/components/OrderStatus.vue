<template>
  <span class="status">{{ status }}</span>
</template>

<script>
import axios from "axios";

export default {
  name: "OrderStatus",
  props: ["orderId"],
  data() {
    return { status: "" };
  },
  mounted() {
    axios.get("/api/orders/status", { params: { id: this.orderId } }).then((r) => {
      this.status = r.data.status;
    });
  },
};
</script>
