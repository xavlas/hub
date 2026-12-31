function trace {
	result=`sqlplus $DB_USER << EOF
	select 'it''s quoted' from dual;
EOF`
}
function count_stock {
	$BIN_DIR/$1.exe $2
}
