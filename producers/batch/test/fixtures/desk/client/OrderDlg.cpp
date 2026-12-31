#include "Jobs.h"

BEGIN_MESSAGE_MAP(COrderDlg, CDialog)
	ON_BN_CLICKED(IDC_EXPORT, OnExport)
END_MESSAGE_MAP()

void COrderDlg::OnExport()
{
	JobRequest request;
	request.SetJobId(JOB_ORDERS);
	request.Save();
	// request.SetJobId("COMMENTED");
}

void COrderDlg::OnClose()
{
	JobRequest* request = new JobRequest();
	request->SetJobId(_T("BILLING_CLOSE"));
	request->Save();
}

void COrderDlg::Ask(const char* id)
{
	JobRequest request;
	request.SetJobId(id);
	request.Save();
}

void COrderDlg::OnCount()
{
	Ask(JOB_STOCK);
}

void COrderDlg::OnEither(bool full)
{
	const char* id = "LOST";
	if (full)
		id = "REPORT";
	JobRequest request;
	request.SetJobId(id);
	request.Save();
}

void COrderDlg::OnRepeat(const Row* row)
{
	JobRequest request;
	request.SetJobId(row->jobId);
	request.Save();
}

void COrderDlg::OnSearch()
{
	JobRequest filter;
	filter.SetJobId("NO_COMMAND");
	OtherThing other;
	other.SetJobId("NOT_A_JOB");
	JobRequest unknown;
	unknown.SetJobId("NOT_IN_TABLE");
	unknown.Save();
}
