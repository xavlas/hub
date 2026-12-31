<template>
  <a class="badge" @click="open">{{ name }} ({{ count }})</a>
</template>

<script>
export default {
  name: "CustomerBadge",
  props: ["name", "id"],
  data() {
    return { count: 0 };
  },
  mounted() {
    fetch(`/customers/search?q=${encodeURIComponent(this.name)}`)
      .then((r) => r.json())
      .then((list) => {
        this.count = list.length;
      });
  },
  methods: {
    open() {
      window.location.href = "/customer.do?command=edit&id=" + this.id;
    },
  },
};
</script>
