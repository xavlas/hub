#pragma once
#define JOB_STOCK "STOCK_COUNT" // the nightly count
constexpr const char* JOB_ORDERS = "ORDER_EXPORT";
class JobRequest {
public:
	void SetJobId(const char* id);
	void Save();
};
