#!/bin/ksh

#-----------------------------------------------------------
# Ce script converti l'ensemble des fichiers du repertoire
# du format dos en format unix.
#-----------------------------------------------------------
ls *.trg > list_$$

for name in `cat list_$$`
do
 grep -l "" ${name} >> list_modif_$$
done

if [[ -s list_modif_$$ ]]
then
 for name in `cat list_modif_$$`
 do
  dos2unix ${name}
 done
 rm list_$$
fi

if [[ -s list_modif_$$ ]]
then
 rm list_modif_$$
fi
