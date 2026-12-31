case $1 in
	billing*) status=$($BIN_DIR/Notifier.exe $1) ;;
	*) $BIN_DIR/$2.exe ;;
esac
$BIN_DIR/notify.sh again
