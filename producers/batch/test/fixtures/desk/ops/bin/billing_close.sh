#!/bin/ksh
# $BIN_DIR/Orphan.exe is only named in this comment
. $BIN_DIR/common.sh
exe=`basename $0`
name=`echo $exe|cut -d. -f1`
trimmed="${name#"${name%%[![:space:]]*}"}"
trace "$name"
if [ "$MODE" = "FULL" ]
then
	program="BillingClose"
else
	program="OrderExport"
fi
if test -s "${BIN_DIR}/Orphan.exe"
then
	echo "Orphan.exe is here"
fi
nohup ${BIN_DIR}/${program}.exe $1 >>$LOG 2>&1 &
$BIN_DIR/notify.sh "$name"
