#!/bin/sh
set -e

# Confere o banco antes de subir: roda o SQL do /api/setup-db e cria as
# colunas novas do schema.prisma. Só adiciona, nunca apaga.
#
# Antes aqui rodava "prisma db push --accept-data-loss 2>/dev/null": nunca
# funcionou no contêiner (erro escondido), e se funcionasse apagaria as
# tabelas da memória da IARA que não estão no schema.
echo "🔄 Conferindo o banco..."
if node scripts/banco-no-boot.js; then
  echo "✅ Banco conferido."
else
  codigo=$?
  echo ""
  if [ "$codigo" = 2 ]; then
    # Falta uma coluna que toda leitura de contatos usa. Subir assim deixaria a
    # IARA muda com o site no ar. Saindo, a versão antiga continua atendendo
    # (a hospedagem só tira a antiga quando esta passa no HEALTHCHECK do
    # Dockerfile) e o contêiner tenta de novo.
    echo "❌❌❌ FALTA COLUNA ESSENCIAL NO BANCO. O app NÃO vai subir."
    echo ""
    exit 1
  fi
  echo "❌❌❌ FALHA AO CONFERIR O BANCO. O app vai subir mesmo assim."
  echo "❌❌❌ Veja o erro acima e rode GET /api/setup-db depois que o banco responder."
  echo ""
  # Fica tentando ao lado do app até o banco voltar e as colunas essenciais existirem.
  node scripts/banco-no-boot.js essenciais &
fi

echo "🚀 Starting server..."
exec node server.js
