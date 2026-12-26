import type { AiAssistantConfig, WhatsAppDeskState } from '../types';

export function createDefaultAiAssistantConfig(): AiAssistantConfig {
  return {
    enabled: true,
    assistantName: 'Assistente FIRE',
    defaultTone: 'profissional',
    enableTextImprovement: true,
    enableAutoReplySuggestions: true,
    enableAudioTranscription: true,
    enableSmartRouting: true,
    enableOsDiagnosis: true,
    companyKnowledgeBase:
      'Atendimento comercial, agendamentos de visita técnica, orçamentos, status de Ordens de Serviço e suporte pós-venda. Horário de atendimento: segunda a sexta das 08:00 às 18:00 e sábado das 08:00 às 12:00.',
    osDiagnosisGuidelines:
      'Priorize segurança elétrica e hidráulica antes de testes em campo. Liste causas mais prováveis primeiro e redija a mensagem ao cliente de forma clara sem fechar valores antes da vistoria.',
    signatureSuffix: ''
  };
}

export function createDefaultWhatsAppDeskState(defaultPhone = ''): WhatsAppDeskState {
  return {
    whatsappMainNumber: defaultPhone,
    autoChatbotEnabled: true,
    autoAiRoutingEnabled: true,
    autoAudioTranscriptionEnabled: true,
    queues: [
      {
        id: 'queue-comercial',
        name: 'Comercial & Orçamentos',
        department: 'Vendas',
        description: 'Novos clientes, cotações de equipamentos, vendas e agendamentos.',
        color: '#b45309',
        assignedEmployeeIds: [],
        distributionRule: 'round_robin',
        keywords: ['orçamento', 'preço', 'valor', 'comprar', 'instalação', 'cotação'],
        greetingMessage: 'Olá! Você está na fila Comercial & Orçamentos. Um consultor já vai atender você.',
        awayMessage: 'Nosso horário comercial é de segunda a sexta, das 08:00 às 18:00. Deixe sua mensagem que retornaremos assim que possível.',
        businessHoursStart: '08:00',
        businessHoursEnd: '18:00',
        active: true
      },
      {
        id: 'queue-suporte',
        name: 'Suporte Técnico & O.S.',
        department: 'Assistência Técnica',
        description: 'Manutenção, defeitos, garantias, acompanhamento de Ordens de Serviço e visitas.',
        color: '#0f766e',
        assignedEmployeeIds: [],
        distributionRule: 'menor_carga',
        keywords: ['defeito', 'manutenção', 'os', 'ordem', 'garantia', 'técnico', 'vazamento', 'não liga', 'parou'],
        greetingMessage: 'Você foi direcionado ao Suporte Técnico. Se possível, informe o número da O.S. ou envie um áudio descrevendo o ocorrido.',
        awayMessage: 'Nossa equipe técnica retorna no próximo dia útil a partir das 08:00. Para emergências, descreva o equipamento e endereço.',
        businessHoursStart: '08:00',
        businessHoursEnd: '18:00',
        active: true
      },
      {
        id: 'queue-financeiro',
        name: 'Financeiro & Pagamentos',
        department: 'Financeiro',
        description: 'Boletos, PIX, segunda via de recibos, notas fiscais e negociação.',
        color: '#4338ca',
        assignedEmployeeIds: [],
        distributionRule: 'manual',
        keywords: ['boleto', 'pix', 'nota', 'recibo', 'pagamento', 'fatura', 'parcela', 'nf'],
        greetingMessage: 'Fila Financeiro acionada. Informe seu CPF/CNPJ ou número da O.S. para agilizar seu atendimento.',
        awayMessage: 'O setor financeiro atende de segunda a sexta, das 08:00 às 17:30.',
        businessHoursStart: '08:00',
        businessHoursEnd: '17:30',
        active: true
      }
    ],
    conversations: [],
    chatbotNodes: [
      {
        id: 'node-start',
        title: 'Boas-vindas & Menu Principal',
        kind: 'menu',
        isStart: true,
        active: true,
        message:
          'Olá! Seja bem-vindo ao atendimento oficial. Escolha uma opção digitando o número correspondente ou envie um áudio/mensagem:',
        options: [
          {
            id: 'opt-1',
            key: '1',
            label: 'Orçamentos e Compras',
            nextNodeId: 'node-comercial',
            targetQueueId: 'queue-comercial'
          },
          {
            id: 'opt-2',
            key: '2',
            label: 'Suporte Técnico / Acompanhar O.S.',
            nextNodeId: 'node-consulta-os',
            targetQueueId: 'queue-suporte'
          },
          {
            id: 'opt-3',
            key: '3',
            label: 'Financeiro, PIX e Recibos',
            nextNodeId: 'node-financeiro',
            targetQueueId: 'queue-financeiro'
          },
          {
            id: 'opt-4',
            key: '4',
            label: 'Tirar Dúvida com Assistente IA',
            nextNodeId: 'node-ia-triagem'
          }
        ]
      },
      {
        id: 'node-comercial',
        title: 'Fila Comercial',
        kind: 'roteamento_fila',
        active: true,
        targetQueueId: 'queue-comercial',
        message: 'Perfeito! Encaminhei sua conversa para nossa equipe Comercial. Enquanto isso, pode informar qual produto ou serviço você precisa.',
        options: []
      },
      {
        id: 'node-consulta-os',
        title: 'Triagem Técnica / Consulta O.S.',
        kind: 'consulta_os',
        active: true,
        targetQueueId: 'queue-suporte',
        nextNodeId: 'node-humano-suporte',
        message: 'Informe o número da sua Ordem de Serviço ou descreva o equipamento e sintoma (você também pode mandar um áudio que nossa IA transcreve automaticamente).',
        options: []
      },
      {
        id: 'node-humano-suporte',
        title: 'Transferência para Técnico',
        kind: 'transferencia_humano',
        active: true,
        targetQueueId: 'queue-suporte',
        message: 'Obrigado pelas informações! Um técnico da fila Suporte Técnico assumirá o atendimento em instantes.',
        options: []
      },
      {
        id: 'node-financeiro',
        title: 'Fila Financeiro',
        kind: 'roteamento_fila',
        active: true,
        targetQueueId: 'queue-financeiro',
        message: 'Encaminhando para o Financeiro. Se precisar de 2ª via de recibo ou chave PIX, informe seu nome ou número da O.S.',
        options: []
      },
      {
        id: 'node-ia-triagem',
        title: 'Resposta Automática com IA Gemini',
        kind: 'ia_resposta',
        active: true,
        message: 'Nosso Assistente IA vai responder sua dúvida agora com base nas políticas da empresa e, se necessário, encaminhar para um atendente humano.',
        aiPromptHint: 'Responda de forma objetiva e cordial, oferecendo encaminhamento para um especialista humano ao final.',
        options: []
      },
      {
        id: 'node-fora-horario',
        title: 'Mensagem Fora do Horário',
        kind: 'fora_horario',
        active: true,
        message: 'No momento estamos fora do horário de expediente. Deixe sua mensagem ou áudio que retornaremos no próximo horário comercial.',
        options: []
      }
    ]
  };
}
