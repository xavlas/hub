-- SPEC523 les champs d'une adresse découpée
create or replace procedure Drop_address_split is
   e exception;
   pragma exception_init (e, -4043);
begin
   execute immediate 'DROP type ADDRESS_SPLIT_tab';
exception
   when e then null;
end;
/

execute Drop_address_split;
drop procedure Drop_address_split;


create or replace TYPE ADDRESS_SPLIT AS OBJECT
(
    bSplittable VARCHAR2(64), -- champ dans lequel on place 'N - X' avec X le message d'erreur ou 'O'
    nStreetNum VARCHAR(4), -- le numéro de voie si il existe
    sSuffix VARCHAR(1), -- champ de l'adverbe multiplicatif
    sStreetType VARCHAR2(4), -- type de la voie (table STRT)
    sStreetName VARCHAR2(22), -- nom de la voie
    sRest VARCHAR2(26) -- le reste si erreur
)

/

CREATE TYPE ADDRESS_SPLIT_tab AS TABLE OF ADDRESS_SPLIT;
