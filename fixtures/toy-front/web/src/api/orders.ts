// The browser front calls the order application directly.
import axios from "axios";

const API = import.meta.env.VITE_ORDERS_API;

export async function orderStatus(id: string): Promise<string> {
  const res = await fetch(`${API}/ws/orders/${id}/status`);
  return res.text();
}

export async function cancelOrder(id: string): Promise<void> {
  await axios.post(`${API}/ws/orders/${id}/cancel`);
}

export async function customerCard(id: string): Promise<string> {
  const res = await fetch(`${API}/customer.do?command=edit&id=${id}`, { method: "GET" });
  return res.text();
}
