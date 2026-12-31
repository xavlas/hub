prompt 'UpdReview.sql'
start $PILOT_BASE/Procedures/UpdReview.sql
/
prompt 'UpdReviewGrouping.sql'
start $PILOT_BASE/Procedures/UpdReviewGrouping.sql
/
CREATE OR REPLACE PUBLIC SYNONYM UPDREVIEW FOR UPDREVIEW;
CREATE OR REPLACE PUBLIC SYNONYM UpdReviewGrouping FOR UpdReviewGrouping;