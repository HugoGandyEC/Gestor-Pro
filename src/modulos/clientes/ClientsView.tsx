import React, { useState, useMemo, useRef } from 'react';
import { 
  UserSquare2, 
  Plus, 
  Search, 
  Upload, 
  Download, 
  Phone, 
  Mail, 
  MapPin, 
  Edit3, 
  Trash2, 
  FileSpreadsheet, 
  CheckCircle2, 
  AlertTriangle,
  FileUp,
  Building2,
  User,
  MessageSquare,
  Wrench,
  Navigation,
  FileText,
  BadgeCheck,
  Star,
  Copy,
  Info,
  Calendar,
  X,
  BarChart3
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Client, ClientAddress } from '../../types';
import { TablePagination } from '../../components/TablePagination';
import { LiveSearchInput } from '../../components/LiveSearchInput';
import { RecordDetailModal } from '../../components/RecordDetailModal';
import { ViewModeToggle, ViewMode } from '../../components/ViewModeToggle';
import { useRowHoverTooltip } from '../../components/RowHoverTooltip';
import {
  parseClientsCsvPreview,
  readSpreadsheetOrCsvToText,
  CLIENT_CSV_TEMPLATE,
  type ClientDuplicatePolicy,
} from '../../utils/clientCsvImport';
import { CatalogExportMenu } from '../../components/CatalogExportMenu';
import { exportClientsData } from '../../utils/catalogExportGenerators';
import { ClientDetailedHistoryPanel } from './ClientDetailedHistoryPanel';

export const ClientsView: React.FC = () => {
  const { 
    clients, 
    serviceOrders,
    companySettings,
    addClient, 
    updateClient, 
    deleteClient, 
    lookupCep, 
    lookupCnpj, 
    importCsvClients 
  } = useApp();

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'pj' | 'pf'>('all');
  const [commercialFilter, setCommercialFilter] = useState<'all' | 'varejo' | 'atacado'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [activeSection, setActiveSection] = useState<'directory' | 'history'>('directory');
  const [historyClientId, setHistoryClientId] = useState<string | 'all'>('all');
  const { showTooltip, hideTooltip, tooltipElement } = useRowHoverTooltip();

  const handleOpenClientHistory = (clientId: string | 'all') => {
    setHistoryClientId(clientId);
    setActiveSection('history');
  };

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Client Modal State
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);

  // Dynamic Type Choice: 'PJ' vs 'PF' & Commercial Profile: 'varejo' vs 'atacado'
  const [personType, setPersonType] = useState<'PJ' | 'PF'>('PJ');
  const [customerType, setCustomerType] = useState<'varejo' | 'atacado'>('varejo');

  // Common Fields
  const [cName, setCName] = useState('');
  const [cTradeName, setCTradeName] = useState('');
  const [cDocument, setCDocument] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cSecondaryPhone, setCSecondaryPhone] = useState('');
  const [cNotes, setCNotes] = useState('');

  // PF Specific
  const [cRg, setCRg] = useState('');
  const [cBirthDate, setCBirthDate] = useState('');

  // PJ Specific
  const [cStateRegistration, setCStateRegistration] = useState('');
  const [cContactPerson, setCContactPerson] = useState('');

  // Multi-Address State
  const [addresses, setAddresses] = useState<ClientAddress[]>([
    {
      id: 'addr-init',
      title: '',
      isDefault: true,
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      referencePoint: ''
    }
  ]);

  const [isLoadingLookup, setIsLoadingLookup] = useState(false);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);

  // Modal to inspect multiple addresses or full client record
  const [viewAddressesClient, setViewAddressesClient] = useState<Client | null>(null);
  const [detailClient, setDetailClient] = useState<Client | null>(null);

  // CSV Import Modal State
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvContent, setCsvContent] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const [isReadingCsvFile, setIsReadingCsvFile] = useState(false);
  const [csvDuplicatePolicy, setCsvDuplicatePolicy] = useState<ClientDuplicatePolicy>('skip');
  const [csvResult, setCsvResult] = useState<{ success: boolean; message: string } | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  const csvPreview = useMemo(() => {
    if (!csvContent.trim()) return null;
    return parseClientsCsvPreview(csvContent, clients);
  }, [csvContent, clients]);

  const filteredClients = useMemo(() => {
    return clients.filter(client => {
      const safeDoc = client.document || '';
      const isPJ = client.personType === 'PJ' || safeDoc.replace(/\D/g, '').length === 14;
      if (typeFilter === 'pj' && !isPJ) return false;
      if (typeFilter === 'pf' && isPJ) return false;

      const cliCommercial = client.customerType || 'varejo';
      if (commercialFilter !== 'all' && cliCommercial !== commercialFilter) return false;

      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();

      // Search in addresses titles and streets too
      const matchesAddress = client.addresses?.some(a => 
        (a.title || '').toLowerCase().includes(term) ||
        (a.street || '').toLowerCase().includes(term) ||
        (a.city || '').toLowerCase().includes(term) ||
        (a.referencePoint && a.referencePoint.toLowerCase().includes(term))
      );

      return (
        (client.name || '').toLowerCase().includes(term) ||
        (client.tradeName && client.tradeName.toLowerCase().includes(term)) ||
        safeDoc.toLowerCase().includes(term) ||
        (client.rg && client.rg.toLowerCase().includes(term)) ||
        (client.contactPerson && client.contactPerson.toLowerCase().includes(term)) ||
        (client.city || '').toLowerCase().includes(term) ||
        (client.phone || '').includes(term) ||
        (client.email || '').toLowerCase().includes(term) ||
        Boolean(matchesAddress)
      );
    });
  }, [clients, searchTerm, typeFilter, commercialFilter]);

  // Reset page when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, typeFilter, commercialFilter]);

  const paginatedClients = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredClients.slice(start, start + itemsPerPage);
  }, [filteredClients, currentPage, itemsPerPage]);

  // Address Handlers
  const handleAddAddress = () => {
    const nextNumber = addresses.length + 1;
    const newAddr: ClientAddress = {
      id: `addr-${Date.now()}-${nextNumber}`,
      title: '',
      isDefault: addresses.length === 0,
      cep: '',
      street: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      referencePoint: ''
    };
    setAddresses(prev => [...prev, newAddr]);
  };

  const handleRemoveAddress = (index: number) => {
    if (addresses.length <= 1) return;
    const wasDefault = addresses[index].isDefault;
    const updated = addresses.filter((_, i) => i !== index);
    if (wasDefault && updated.length > 0) {
      updated[0].isDefault = true;
    }
    setAddresses(updated);
  };

  const handleSetDefaultAddress = (index: number) => {
    setAddresses(prev => prev.map((addr, i) => ({
      ...addr,
      isDefault: i === index
    })));
  };

  const handleUpdateAddressField = (index: number, field: keyof ClientAddress, value: any) => {
    setAddresses(prev => prev.map((addr, i) => {
      if (i === index) {
        return { ...addr, [field]: value };
      }
      return addr;
    }));
  };

  // Lookup CEP for a specific address
  const handleCepSearchForAddress = async (index: number) => {
    const targetAddr = addresses[index];
    if (!targetAddr.cep || targetAddr.cep.replace(/\D/g, '').length < 8) {
      setLookupMessage(`Informe um CEP válido para o endereço "${targetAddr.title}".`);
      return;
    }
    setIsLoadingLookup(true);
    setLookupMessage(null);
    try {
      const data = await lookupCep(targetAddr.cep);
      if (data) {
        setAddresses(prev => prev.map((addr, i) => {
          if (i === index) {
            return {
              ...addr,
              street: data.street || addr.street,
              neighborhood: data.neighborhood || addr.neighborhood,
              city: data.city || addr.city,
              state: data.state || addr.state
            };
          }
          return addr;
        }));
        setLookupMessage(`Endereço "${targetAddr.title}" atualizado via ViaCEP: ${data.street}, ${data.neighborhood} - ${data.city}/${data.state}`);
      } else {
        setLookupMessage('CEP não localizado no ViaCEP.');
      }
    } catch {
      setLookupMessage('Erro ao consultar CEP.');
    } finally {
      setIsLoadingLookup(false);
    }
  };

  // Lookup CNPJ via BrasilAPI / Receita
  const handleCnpjSearch = async () => {
    const cleanDoc = cDocument.replace(/\D/g, '');
    if (cleanDoc.length !== 14) {
      setLookupMessage('Para consulta na Receita Federal, digite um CNPJ com 14 dígitos.');
      return;
    }
    setIsLoadingLookup(true);
    setLookupMessage(null);
    try {
      const data = await lookupCnpj(cDocument);
      if (data) {
        setCName(data.name || '');
        setCTradeName(data.tradeName || '');
        if (data.phone) setCPhone(data.phone);
        if (data.email) setCEmail(data.email);

        // Update first address with Receita Federal data
        setAddresses(prev => {
          if (prev.length === 0) return prev;
          const [first, ...rest] = prev;
          return [
            {
              ...first,
              title: first.title || 'Sede Principal (Receita)',
              cep: data.cep || first.cep,
              street: data.street || first.street,
              number: data.number || first.number,
              neighborhood: (data as any).neighborhood || first.neighborhood,
              city: data.city || first.city,
              state: data.state || first.state,
              isDefault: true
            },
            ...rest
          ];
        });

        setLookupMessage(`Dados da Receita obtidos: ${data.name}. Endereço principal preenchido.`);
      } else {
        setLookupMessage('CNPJ não encontrado ou serviço da Receita indisponível.');
      }
    } catch {
      setLookupMessage('Erro ao consultar CNPJ.');
    } finally {
      setIsLoadingLookup(false);
    }
  };

  const handleOpenAdd = () => {
    setEditingClientId(null);
    setPersonType('PJ');
    setCustomerType('varejo');
    setCName('');
    setCTradeName('');
    setCDocument('');
    setCRg('');
    setCBirthDate('');
    setCStateRegistration('');
    setCContactPerson('');
    setCEmail('');
    setCPhone('');
    setCSecondaryPhone('');
    setCNotes('');
    setLookupMessage(null);

    // Initial default address
    setAddresses([
      {
        id: `addr-${Date.now()}`,
        title: '',
        isDefault: true,
        cep: '',
        street: '',
        number: '',
        complement: '',
        neighborhood: '',
        city: '',
        state: '',
        referencePoint: ''
      }
    ]);

    setIsClientModalOpen(true);
  };

  const handleOpenEdit = (c: Client) => {
    setEditingClientId(c.id);
    const isPj = c.personType ? c.personType === 'PJ' : c.document.replace(/\D/g, '').length === 14;
    setPersonType(isPj ? 'PJ' : 'PF');
    setCustomerType(c.customerType || 'varejo');
    setCName(c.name);
    setCTradeName(c.tradeName || '');
    setCDocument(c.document);
    setCRg(c.rg || '');
    setCBirthDate(c.birthDate || '');
    setCStateRegistration(c.stateRegistration || '');
    setCContactPerson(c.contactPerson || '');
    setCEmail(c.email);
    setCPhone(c.phone);
    setCSecondaryPhone(c.secondaryPhone || '');
    setCNotes(c.notes || '');
    setLookupMessage(null);

    // If client has stored multiple addresses, use them; otherwise, build from legacy fields
    if (c.addresses && c.addresses.length > 0) {
      setAddresses(c.addresses);
    } else {
      setAddresses([
        {
          id: `addr-${c.id}-1`,
          title: isPj ? 'Sede Principal' : 'Residência Principal',
          isDefault: true,
          cep: c.cep || '01001-000',
          street: c.street || '',
          number: c.number || '',
          complement: c.complement || '',
          neighborhood: c.neighborhood || '',
          city: c.city || 'São Paulo',
          state: c.state || 'SP',
          referencePoint: ''
        }
      ]);
    }

    setIsClientModalOpen(true);
  };

  // Change Person Type handler
  const handleSwitchPersonType = (newType: 'PJ' | 'PF') => {
    if (newType === personType) return;
    setPersonType(newType);

    // If address title was still the default one, adjust title suggestion
    setAddresses(prev => prev.map((addr, idx) => {
      if (idx === 0) {
        if (newType === 'PJ' && addr.title === 'Residência Principal') {
          return { ...addr, title: 'Sede Principal' };
        }
        if (newType === 'PF' && addr.title === 'Sede Principal') {
          return { ...addr, title: 'Residência Principal' };
        }
      }
      return addr;
    }));
  };

  const handleSaveClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;

    // Pick default address or first address
    const defaultAddr = addresses.find(a => a.isDefault) || addresses[0] || {
      id: `addr-${Date.now()}`,
      title: personType === 'PJ' ? 'Sede' : 'Residência',
      isDefault: true,
      cep: '01001-000',
      street: 'Rua Principal',
      number: '100',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP'
    };

    const clientPayload: Omit<Client, 'id' | 'createdAt'> = {
      personType,
      customerType,
      name: cName.trim(),
      tradeName: cTradeName.trim() || undefined,
      document: cDocument.trim(),
      rg: personType === 'PF' ? (cRg.trim() || undefined) : undefined,
      birthDate: personType === 'PF' ? (cBirthDate.trim() || undefined) : undefined,
      stateRegistration: personType === 'PJ' ? (cStateRegistration.trim() || undefined) : undefined,
      contactPerson: personType === 'PJ' ? (cContactPerson.trim() || undefined) : undefined,
      email: cEmail.trim() || 'cliente@contato.com.br',
      phone: cPhone.trim() || '(11) 98765-4321',
      secondaryPhone: cSecondaryPhone.trim() || undefined,
      // Keep root address in sync with primary/default address
      cep: defaultAddr.cep || '01001-000',
      street: defaultAddr.street || 'Rua Principal',
      number: defaultAddr.number || '100',
      complement: defaultAddr.complement || undefined,
      neighborhood: defaultAddr.neighborhood || 'Centro',
      city: defaultAddr.city || 'São Paulo',
      state: defaultAddr.state || 'SP',
      addresses: addresses.map(a => ({
        ...a,
        title: a.title.trim() || 'Endereço',
        street: a.street.trim() || 'Rua',
        number: a.number.trim() || 'S/N',
        neighborhood: a.neighborhood.trim() || 'Bairro',
        city: a.city.trim() || 'São Paulo',
        state: a.state.trim().toUpperCase() || 'SP'
      })),
      notes: cNotes.trim() || undefined
    };

    if (editingClientId) {
      updateClient(editingClientId, clientPayload);
    } else {
      addClient(clientPayload);
    }

    setIsClientModalOpen(false);
  };


  const handleDownloadCsvTemplate = () => {
    const blob = new Blob(['\uFEFF' + CLIENT_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'modelo_importacao_clientes.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsReadingCsvFile(true);
    setCsvResult(null);
    try {
      const text = await readSpreadsheetOrCsvToText(file);
      if (!text.trim()) {
        setCsvResult({ success: false, message: 'O arquivo selecionado está vazio.' });
        return;
      }
      setCsvContent(text);
      setCsvFileName(file.name);
    } catch {
      setCsvResult({
        success: false,
        message: 'Não foi possível ler o arquivo. Envie uma planilha .CSV, .TXT, .XLSX ou .XLS válida.'
      });
    } finally {
      setIsReadingCsvFile(false);
      e.target.value = '';
    }
  };

  const handleProcessCsv = () => {
    if (!csvContent.trim()) {
      setCsvResult({ success: false, message: 'Selecione um arquivo ou cole os dados antes de importar.' });
      return;
    }
    const res = importCsvClients(csvContent, { duplicatePolicy: csvDuplicatePolicy });
    setCsvResult({ success: res.success, message: res.message });
    if (res.success && ((res.count || 0) > 0 || (res.updatedCount || 0) > 0)) {
      setCsvContent('');
      setCsvFileName('');
    }
  };

  // Helper to get client orders
  const getClientOrdersCount = (clientId: string) => {
    return serviceOrders.filter(os => os.clientId === clientId).length;
  };

  // Suggestions for address titles based on type
  const addressTitleSuggestions = personType === 'PJ'
    ? ['Sede Principal', 'Filial 01', 'Obra / Instalação', 'Galpão / Depósito', 'Fábrica', 'Portaria de Serviços']
    : ['Residência', 'Obra / Construção', 'Casa de Campo / Chácara', 'Casa de Praia', 'Consultório / Escritório', 'Local de Entrega'];

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#d8d8d8]">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#f6eff1] text-[#53383e] rounded-xl border border-[#d8d8d8] shrink-0">
              <UserSquare2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-[#363739] tracking-tight sm:whitespace-nowrap">
                Base de Clientes
              </h1>
              <p className="text-xs text-[#707174] mt-0.5 max-w-2xl line-clamp-2 leading-relaxed">
                Cadastre e gerencie clientes Pessoa Física e Jurídica com múltiplos endereços e histórico completo.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            onClick={() => {
              setCsvContent('');
              setCsvFileName('');
              setCsvDuplicatePolicy('skip');
              setCsvResult(null);
              setIsCsvModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#363739] bg-white border border-[#d8d8d8] rounded-lg hover:bg-[#f4f5f6] transition-colors shadow-2xs cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#707174]" />
            Importar CSV / Excel
          </button>

          <CatalogExportMenu
            label="Exportar Clientes"
            entityName="Clientes"
            count={filteredClients.length}
            onExport={(format) => exportClientsData(filteredClients, format, companySettings)}
          />

          <button
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#53383e] hover:bg-[#432c32] rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      {/* Menu da Aba de Clientes: Cadastro vs Histórico Detalhado */}
      <div className="flex items-center gap-2 border-b border-[#d8d8d8] pb-2 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveSection('directory')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
            activeSection === 'directory'
              ? 'bg-[#53383e] text-white shadow-xs'
              : 'text-[#363739] hover:bg-[#d8d8d8]/50'
          }`}
        >
          <UserSquare2 className="w-3.5 h-3.5" />
          <span>Cadastro de Clientes ({clients.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSection('history')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
            activeSection === 'history'
              ? 'bg-[#53383e] text-white shadow-xs'
              : 'text-[#363739] hover:bg-[#d8d8d8]/50'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Histórico Detalhado (OS, Lucro, Custos, Garantias & Financeiro)</span>
        </button>
      </div>

      {activeSection === 'history' ? (
        <ClientDetailedHistoryPanel
          selectedClientId={historyClientId}
          onSelectClientId={setHistoryClientId}
        />
      ) : (
      <>
      {/* Filters and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3 justify-between items-center">
          <div className="w-full md:w-96">
            <LiveSearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Buscar por nome, fantasia, CPF/CNPJ, RG, contato ou título de endereço..."
              emptyLabel="Nenhum cliente"
              inputClassName="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:bg-white"
              getOptions={(query) => {
                const q = query.toLowerCase();
                return clients
                  .filter(
                    c =>
                      c.name.toLowerCase().includes(q) ||
                      (c.tradeName || '').toLowerCase().includes(q) ||
                      (c.document || '').toLowerCase().includes(q) ||
                      (c.phone || '').toLowerCase().includes(q) ||
                      (c.city || '').toLowerCase().includes(q)
                  )
                  .map(c => ({
                    id: c.id,
                    title: c.name,
                    subtitle: `${c.document || c.phone || 'Sem documento'}${c.city ? ` · ${c.city}/${c.state}` : ''}`,
                    badgeText: c.customerType === 'atacado' ? 'Atacadista' : 'Varejista',
                    badgeClassName:
                      c.customerType === 'atacado'
                        ? 'shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800'
                        : 'shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600',
                    data: c
                  }));
              }}
              onSelect={(opt) => setSearchTerm(opt.data.name)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <span className="text-xs font-semibold text-[#707174]">Pessoa:</span>
            <div className="inline-flex rounded-lg border border-[#d8d8d8] p-0.5 bg-[#f4f5f6] text-xs">
              <button
                onClick={() => setTypeFilter('all')}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${typeFilter === 'all' ? 'bg-[#53383e] text-white shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                Todos
              </button>
              <button
                onClick={() => setTypeFilter('pj')}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${typeFilter === 'pj' ? 'bg-[#53383e] text-white font-semibold shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                PJ
              </button>
              <button
                onClick={() => setTypeFilter('pf')}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${typeFilter === 'pf' ? 'bg-[#363739] text-white font-semibold shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                PF
              </button>
            </div>

            <span className="text-xs font-semibold text-[#707174] ml-1">Perfil:</span>
            <div className="inline-flex rounded-lg border border-[#d8d8d8] p-0.5 bg-[#f4f5f6] text-xs">
              <button
                onClick={() => setCommercialFilter('all')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${commercialFilter === 'all' ? 'bg-[#363739] text-white shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                Todos
              </button>
              <button
                onClick={() => setCommercialFilter('varejo')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${commercialFilter === 'varejo' ? 'bg-slate-700 text-white shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                Varejo
              </button>
              <button
                onClick={() => setCommercialFilter('atacado')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${commercialFilter === 'atacado' ? 'bg-purple-700 text-white shadow-2xs' : 'text-[#363739] hover:bg-[#d8d8d8]/50'}`}
              >
                Atacado
              </button>
            </div>

            <ViewModeToggle viewMode={viewMode} onChange={setViewMode} className="ml-auto sm:ml-1" />
          </div>
        </div>
      </div>

      {/* Listagem em Linha Única (com Hover de Descrição) ou Grade em Cards */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {filteredClients.length === 0 ? (
          <div className="text-center py-12 text-xs text-slate-400">
            <UserSquare2 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            Nenhum cliente encontrado com os filtros selecionados.
          </div>
        ) : viewMode === 'list' ? (
          <div className="overflow-x-auto">
            <table className="dense-table text-left text-xs">
              <thead>
                <tr>
                  <th className="hidden md:table-cell">Tipo</th>
                  <th>Cliente</th>
                  <th className="hidden md:table-cell">CPF / CNPJ</th>
                  <th>Telefone</th>
                  <th className="hidden md:table-cell">Cidade / UF</th>
                  <th className="hidden md:table-cell text-center">OS</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="text-slate-700">
                {paginatedClients.map((client) => {
                  const isPJ = client.personType === 'PJ' || (client.document || '').replace(/\D/g, '').length === 14;
                  const ordersCount = getClientOrdersCount(client.id);
                  const clientAddresses = client.addresses && client.addresses.length > 0
                    ? client.addresses
                    : [{
                        id: 'default',
                        title: 'Principal',
                        isDefault: true,
                        cep: client.cep,
                        street: client.street,
                        number: client.number,
                        complement: client.complement,
                        neighborhood: client.neighborhood,
                        city: client.city,
                        state: client.state,
                        referencePoint: ''
                      }];
                  const primaryAddress = clientAddresses.find(a => a.isDefault) || clientAddresses[0];

                  return (
                    <tr
                      key={client.id}
                      className="dense-row"
                      onMouseEnter={(e) =>
                        showTooltip(e, {
                          title: client.name,
                          subtitle: `${isPJ ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)'} · ${client.customerType === 'atacado' ? 'Cliente Atacadista' : 'Cliente Varejista'}${client.tradeName ? ` · Fantasia: ${client.tradeName}` : ''}`,
                          description: client.notes,
                          fields: [
                            { label: isPJ ? 'CNPJ' : 'CPF', value: client.document || 'Não informado' },
                            ...(isPJ && client.stateRegistration ? [{ label: 'Inscrição Estadual', value: client.stateRegistration }] : []),
                            ...(!isPJ && client.rg ? [{ label: 'RG', value: client.rg }] : []),
                            { label: 'Telefone', value: client.phone || 'Não informado' },
                            { label: 'E-mail', value: client.email || 'Não informado' },
                            ...(client.contactPerson ? [{ label: 'Responsável', value: client.contactPerson }] : []),
                            { label: 'OS Vinculadas', value: `${ordersCount} ordem(ns)` },
                            {
                              label: `Endereço Principal (${clientAddresses.length} cad.)`,
                              value: `${primaryAddress.street || '—'}, ${primaryAddress.number || 'S/N'} · ${primaryAddress.neighborhood ? `${primaryAddress.neighborhood} · ` : ''}${primaryAddress.city}/${primaryAddress.state}${primaryAddress.cep ? ` · CEP ${primaryAddress.cep}` : ''}`,
                              fullWidth: true
                            }
                          ]
                        })
                      }
                      onMouseLeave={hideTooltip}
                    >
                      <td className="hidden md:table-cell font-mono text-[11px]">
                        <span className={`font-bold ${isPJ ? 'text-indigo-700' : 'text-emerald-700'}`}>
                          {isPJ ? 'PJ' : 'PF'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 mx-1">·</span>
                        <span className={client.customerType === 'atacado' ? 'font-bold text-purple-700' : 'text-slate-600'}>
                          {client.customerType === 'atacado' ? 'Atac.' : 'Var.'}
                        </span>
                      </td>
                      <td className="font-bold text-slate-900">{client.name}</td>
                      <td className="hidden md:table-cell font-mono text-slate-600 tabular-nums">{client.document || '—'}</td>
                      <td className="font-mono text-slate-700 tabular-nums">{client.phone || '—'}</td>
                      <td className="hidden md:table-cell text-slate-600">{primaryAddress.city}/{primaryAddress.state}</td>
                      <td className="hidden md:table-cell text-center font-mono font-bold text-slate-700 tabular-nums">{ordersCount}</td>
                      <td className="text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenClientHistory(client.id)}
                            className="p-1.5 text-[#53383e] hover:bg-[#f6eff1] rounded-md transition-colors cursor-pointer"
                            title="Abrir Histórico Detalhado (OS, Lucro, Custos, Garantias e Financeiro)"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailClient(client)}
                            className="list-plus-btn"
                            title="Abrir todos os dados do cliente"
                            aria-label={`Ver detalhes de ${client.name}`}
                          >
                            +
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(client)}
                            className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                            title="Editar Cadastro"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Deseja realmente remover o cliente "${client.name}"?`)) {
                                deleteClient(client.id);
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                            title="Excluir Cliente"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 bg-slate-50/40">
            {paginatedClients.map((client) => {
              const isPJ = client.personType === 'PJ' || (client.document || '').replace(/\D/g, '').length === 14;
              const ordersCount = getClientOrdersCount(client.id);
              const cleanPhone = (client.phone || '').replace(/\D/g, '');
              const clientAddresses = client.addresses && client.addresses.length > 0
                ? client.addresses
                : [{
                    id: 'default',
                    title: 'Principal',
                    isDefault: true,
                    cep: client.cep,
                    street: client.street,
                    number: client.number,
                    complement: client.complement,
                    neighborhood: client.neighborhood,
                    city: client.city,
                    state: client.state,
                    referencePoint: ''
                  }];
              const primaryAddress = clientAddresses.find(a => a.isDefault) || clientAddresses[0];

              return (
                <div
                  key={client.id}
                  className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 leading-snug break-words">
                          {client.name}
                        </h3>
                        {client.tradeName && (
                          <p className="text-xs text-slate-500 truncate">{client.tradeName}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDetailClient(client)}
                        className="list-plus-btn shrink-0"
                        title="Abrir todos os dados do cliente"
                        aria-label={`Ver detalhes de ${client.name}`}
                      >
                        +
                      </button>
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-slate-500">
                      <span className={`font-bold ${isPJ ? 'text-indigo-700' : 'text-emerald-700'}`}>
                        {isPJ ? 'Pessoa Jurídica' : 'Pessoa Física'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={client.customerType === 'atacado' ? 'font-bold text-purple-700' : 'font-medium text-slate-600'}>
                        {client.customerType === 'atacado' ? 'Atacadista' : 'Varejista'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{ordersCount} OS</span>
                    </div>

                    <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-700">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">{isPJ ? 'CNPJ' : 'CPF'}:</span>
                        <span className="font-mono font-semibold tabular-nums">{client.document || '—'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Telefone:</span>
                        <span className="font-mono tabular-nums">{client.phone || '—'}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">E-mail:</span>
                        <span className="truncate max-w-[200px]">{client.email || '—'}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 pt-1 truncate">
                        {primaryAddress.street || '—'}, {primaryAddress.number || 'S/N'} · {primaryAddress.city}/{primaryAddress.state}
                      </div>
                    </div>

                    {client.notes && (
                      <p className="text-[11px] text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5 line-clamp-2">
                        {client.notes}
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 font-mono">
                      {clientAddresses.length} endereço(s)
                    </span>
                    <div className="flex items-center gap-1">
                      {cleanPhone && (
                        <a
                          href={`https://wa.me/55${cleanPhone}`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                          title="Chamar no WhatsApp"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenClientHistory(client.id)}
                        className="p-1.5 text-[#53383e] hover:bg-[#f6eff1] rounded-md transition-colors cursor-pointer"
                        title="Abrir Histórico Detalhado (OS, Lucro, Custos, Garantias e Financeiro)"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(client)}
                        className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                        title="Editar Cadastro"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Deseja realmente remover o cliente "${client.name}"?`)) {
                            deleteClient(client.id);
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                        title="Excluir Cliente"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Paginação da Tabela de Clientes */}
        <TablePagination
          currentPage={currentPage}
          totalItems={filteredClients.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={setItemsPerPage}
          itemName="clientes cadastrados"
        />
      </div>
      </>
      )}

      {tooltipElement}

      {/* Modal Completa do Cliente (Aberta pelo botão +) */}
      {(() => {
        if (!detailClient) return null;
        const c = detailClient;
        const isPJ = c.personType === 'PJ' || c.document.replace(/\D/g, '').length === 14;
        const cleanPhone = c.phone.replace(/\D/g, '');
        const clientAddresses = c.addresses && c.addresses.length > 0
          ? c.addresses
          : [{
              id: 'default',
              title: isPJ ? 'Sede Principal' : 'Residência Principal',
              isDefault: true,
              cep: c.cep,
              street: c.street,
              number: c.number,
              complement: c.complement,
              neighborhood: c.neighborhood,
              city: c.city,
              state: c.state,
              referencePoint: ''
            }];

        return (
          <RecordDetailModal
            isOpen={true}
            onClose={() => setDetailClient(null)}
            title={c.name}
            subtitle={c.tradeName ? `${isPJ ? 'Nome Fantasia' : 'Referência'}: ${c.tradeName}` : undefined}
            statusText={c.customerType === 'atacado' ? 'Cliente Atacadista' : 'Cliente Varejista'}
            statusClassName={c.customerType === 'atacado' ? 'text-purple-700' : 'text-slate-600'}
            sections={[
              {
                heading: 'Identificação & Perfil',
                fields: [
                  { label: 'Tipo de Pessoa', value: isPJ ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)' },
                  { label: isPJ ? 'CNPJ' : 'CPF', value: c.document || 'Não informado' },
                  ...(!isPJ && c.rg ? [{ label: 'RG', value: c.rg }] : []),
                  ...(!isPJ && c.birthDate ? [{ label: 'Data de Nascimento', value: c.birthDate }] : []),
                  ...(isPJ && c.stateRegistration ? [{ label: 'Inscrição Estadual', value: c.stateRegistration }] : []),
                  ...(c.contactPerson ? [{ label: 'Responsável / Contato', value: c.contactPerson }] : []),
                  { label: 'Ordens de Serviço Vinculadas', value: `${getClientOrdersCount(c.id)} OS(s)` }
                ]
              },
              {
                heading: 'Contato & Observações',
                fields: [
                  { label: 'Telefone Principal', value: c.phone || 'Não informado' },
                  ...(c.secondaryPhone ? [{ label: 'Telefone Secundário', value: c.secondaryPhone }] : []),
                  { label: 'E-mail', value: c.email || 'Não informado' },
                  ...(c.notes ? [{ label: 'Observações', value: c.notes, fullWidth: true }] : [])
                ]
              }
            ]}
            customContent={
              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Endereços Cadastrados ({clientAddresses.length})
                </h4>
                <div className="space-y-2">
                  {clientAddresses.map((addr, idx) => (
                    <div key={addr.id || idx} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                      <div className="font-bold text-slate-900">
                        {addr.title} {addr.isDefault ? '(Principal)' : ''}
                      </div>
                      <div className="text-slate-700 mt-0.5">
                        {addr.street || '—'}, {addr.number || 'S/N'}
                        {addr.complement ? ` · ${addr.complement}` : ''}
                        {addr.neighborhood ? ` · ${addr.neighborhood}` : ''}
                      </div>
                      <div className="text-slate-500 mt-0.5 font-mono text-[11px]">
                        {addr.city}/{addr.state} {addr.cep ? `· CEP ${addr.cep}` : ''}
                        {addr.referencePoint ? ` · Ref.: ${addr.referencePoint}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            }
            actions={
              <>
                {cleanPhone && (
                  <a
                    href={`https://wa.me/55${cleanPhone}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
                {clientAddresses.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailClient(null);
                      setViewAddressesClient(c);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Endereços</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDetailClient(null);
                    handleOpenClientHistory(c.id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#53383e] bg-[#f6eff1] hover:bg-[#ebdde1] border border-[#d8c4ca] rounded-lg cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Histórico Completo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailClient(null);
                    handleOpenEdit(c);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Editar Cliente</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Deseja realmente remover o cliente "${c.name}"?`)) {
                      deleteClient(c.id);
                      setDetailClient(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir</span>
                </button>
              </>
            }
          />
        );
      })()}

      {/* MODAL CADASTRO / EDIÇÃO DE CLIENTE (COM SELETOR PJ / PF E MÚLTIPLOS ENDEREÇOS) */}
      {isClientModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl p-6 border border-slate-200 max-h-[92vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex justify-between items-center pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className={`p-2 rounded-xl ${personType === 'PJ' ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {personType === 'PJ' ? <Building2 className="w-5 h-5" /> : <User className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {editingClientId ? 'Editar Cadastro de Cliente' : 'Novo Cliente'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Preencha os dados e gerencie múltiplos endereços com títulos de referência.
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsClientModalOpen(false)} 
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClient} className="space-y-5 text-xs mt-4">
              {/* ALERTA DE LOOKUP */}
              {lookupMessage && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 flex items-center gap-2 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{lookupMessage}</span>
                </div>
              )}

              {/* SELETOR DINÂMICO DE TIPO: PESSOA JURÍDICA VS PESSOA FÍSICA */}
              <div className="bg-[#f4f5f6] p-1.5 rounded-xl border border-[#d8d8d8]">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSwitchPersonType('PJ')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                      personType === 'PJ'
                        ? 'bg-[#53383e] text-white shadow-sm'
                        : 'text-[#363739] hover:text-[#53383e] hover:bg-[#d8d8d8]/40'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    <span>Pessoa Jurídica (PJ)</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-normal ${personType === 'PJ' ? 'bg-white/20 text-white' : 'bg-[#d8d8d8] text-[#363739]'}`}>
                      CNPJ
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchPersonType('PF')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                      personType === 'PF'
                        ? 'bg-[#363739] text-white shadow-sm'
                        : 'text-[#363739] hover:text-[#53383e] hover:bg-[#d8d8d8]/40'
                    }`}
                  >
                    <User className="w-4 h-4" />
                    <span>Pessoa Física (PF)</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-normal ${personType === 'PF' ? 'bg-white/20 text-white' : 'bg-[#d8d8d8] text-[#363739]'}`}>
                      CPF + RG
                    </span>
                  </button>
                </div>
              </div>

              {/* SELETOR DE PERFIL COMERCIAL: VAREJISTA VS ATACADISTA */}
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                    Tipo de Cliente / Tabela de Preço *
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Somente clientes <strong className="text-purple-700">Atacadistas</strong> liberam preços de atacado no PDV e Vendas.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomerType('varejo')}
                    className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                      customerType === 'varejo'
                        ? 'bg-white border-slate-800 ring-2 ring-slate-900/10 shadow-xs'
                        : 'bg-white/60 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-xs">Cliente Varejista (Varejo)</span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        customerType === 'varejo' ? 'bg-slate-800 text-white' : 'bg-slate-200 text-slate-600'
                      }`}>
                        Padrão
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Utiliza apenas a tabela de preços de varejo no balcão e vendas.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCustomerType('atacado')}
                    className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                      customerType === 'atacado'
                        ? 'bg-purple-50 border-purple-600 ring-2 ring-purple-600/15 shadow-xs'
                        : 'bg-white/60 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-purple-950 text-xs">Cliente Atacadista (Atacado)</span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        customerType === 'atacado' ? 'bg-purple-700 text-white' : 'bg-purple-100 text-purple-700'
                      }`}>
                        Libera Atacado
                      </span>
                    </div>
                    <p className="text-[11px] text-purple-800/80 mt-0.5">
                      Libera os valores da tabela de atacado ao selecionar este cliente no PDV e Vendas.
                    </p>
                  </button>
                </div>
              </div>

              {/* CAMPOS ESPECÍFICOS DE ACORDO COM A ESCOLHA */}
              {personType === 'PJ' ? (
                /* ===================== PESSOA JURÍDICA ===================== */
                <div className="space-y-4">
                  {/* CNPJ com Consulta na Receita */}
                  <div className="p-3.5 bg-indigo-50/60 rounded-xl border border-indigo-100 space-y-2">
                    <span className="font-bold text-indigo-900 uppercase tracking-wider text-[11px] block">
                      Dados Fiscais da Empresa (Receita Federal)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                      <div className="sm:col-span-2">
                        <label className="block text-slate-700 mb-1 font-semibold">CNPJ da Empresa (Opcional)</label>
                        <input
                          type="text"
                          placeholder="Ex: 12.345.678/0001-90 (Opcional)"
                          value={cDocument}
                          onChange={(e) => setCDocument(e.target.value)}
                          className="w-full p-2 bg-white border border-slate-300 rounded-lg font-mono font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isLoadingLookup}
                        onClick={handleCnpjSearch}
                        className="w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors flex items-center justify-center gap-1.5 shadow-2xs h-[36px]"
                      >
                        {isLoadingLookup ? 'Consultando...' : 'Buscar na Receita Federal'}
                      </button>
                    </div>
                    <p className="text-[10px] text-indigo-700">
                      A busca preenche automaticamente Razão Social, Nome Fantasia, Contato e o Endereço Principal.
                    </p>
                  </div>

                  {/* Razão Social e Nome Fantasia */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 mb-1 font-semibold">Razão Social *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Metalúrgica Precision do Brasil Ltda"
                        value={cName}
                        onChange={(e) => setCName(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 mb-1 font-semibold">Nome Fantasia</label>
                      <input
                        type="text"
                        placeholder="Ex: Precision Usinagem & Caldeiraria"
                        value={cTradeName}
                        onChange={(e) => setCTradeName(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Inscrição Estadual e Pessoa de Contato / Síndico */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 mb-1 font-semibold">Inscrição Estadual (IE)</label>
                      <input
                        type="text"
                        placeholder="Ex: 635.882.110.114 ou Isento"
                        value={cStateRegistration}
                        onChange={(e) => setCStateRegistration(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 mb-1 font-semibold">Pessoa de Contato / Responsável / Síndico</label>
                      <input
                        type="text"
                        placeholder="Ex: Engº Carlos Eduardo ou Síndico Marcos"
                        value={cContactPerson}
                        onChange={(e) => setCContactPerson(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* ===================== PESSOA FÍSICA ===================== */
                <div className="space-y-4">
                  {/* CPF e RG (CAMPO DE RG REQUISITADO PELO USUÁRIO) */}
                  <div className="p-3.5 bg-emerald-50/60 rounded-xl border border-emerald-100 space-y-2">
                    <span className="font-bold text-emerald-900 uppercase tracking-wider text-[11px] block">
                      Documentação Pessoal (CPF & RG)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-700 mb-1 font-semibold">CPF do Cliente (Opcional)</label>
                        <input
                          type="text"
                          placeholder="Ex: 123.456.789-00 (Opcional)"
                          value={cDocument}
                          onChange={(e) => setCDocument(e.target.value)}
                          className="w-full p-2 bg-white border border-slate-300 rounded-lg font-mono font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 mb-1 font-semibold">
                          RG (Registro Geral - Opcional)
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: 28.910.345-X SSP/SP (Opcional)"
                          value={cRg}
                          onChange={(e) => setCRg(e.target.value)}
                          className="w-full p-2 bg-white border border-slate-300 rounded-lg font-mono font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Nome Completo e Apelido/Tratamento */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-slate-700 mb-1 font-semibold">Nome Completo do Cliente *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Dr. Roberto Camargo de Oliveira"
                        value={cName}
                        onChange={(e) => setCName(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 mb-1 font-semibold">Data de Nascimento</label>
                      <input
                        type="date"
                        value={cBirthDate}
                        onChange={(e) => setCBirthDate(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 mb-1 font-semibold">Como prefere ser chamado / Referência (Opcional)</label>
                    <input
                      type="text"
                      placeholder="Ex: Dr. Roberto (Clínica) ou Seu Camargo"
                      value={cTradeName}
                      onChange={(e) => setCTradeName(e.target.value)}
                      className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                    />
                  </div>
                </div>
              )}

              {/* CONTATOS & TELEFONES (COMUM PARA AMBOS) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">Telefone Principal / WhatsApp *</label>
                  <input
                    type="text"
                    required
                    placeholder="(11) 98765-4321"
                    value={cPhone}
                    onChange={(e) => setCPhone(e.target.value)}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">Telefone Secundário / Fixo</label>
                  <input
                    type="text"
                    placeholder="(11) 3300-2211"
                    value={cSecondaryPhone}
                    onChange={(e) => setCSecondaryPhone(e.target.value)}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold">E-mail de Contato / Notificações</label>
                  <input
                    type="email"
                    placeholder={personType === 'PJ' ? 'financeiro@empresa.com.br' : 'cliente@gmail.com'}
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              {/* =========================================================================
                  SEÇÃO DE MÚLTIPLOS ENDEREÇOS COM TÍTULOS DE REFERÊNCIA DIFERENTES
                  ========================================================================= */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-blue-600" />
                      <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        Endereços Cadastrados & Locais de Atendimento ({addresses.length})
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {personType === 'PJ'
                        ? 'Cadastre múltiplos endereços para esta Pessoa Jurídica (Sede, Filiais, Depósitos, Obras, Galpões) com títulos de referência diferentes.'
                        : 'Cadastre múltiplos endereços para esta Pessoa Física (Residência, Chácara, Obra, Consultório, Casa de Praia) com títulos de referência diferentes.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddAddress}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#53383e] hover:bg-[#432c32] rounded-lg shadow-2xs transition-colors shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    + Adicionar Outro Endereço
                  </button>
                </div>

                {/* Lista de Endereços */}
                <div className="space-y-4">
                  {addresses.map((addr, index) => (
                    <div 
                      key={addr.id || index}
                      className={`p-3.5 rounded-xl border transition-all ${
                        addr.isDefault 
                          ? 'bg-white border-blue-300 ring-2 ring-blue-100 shadow-xs' 
                          : 'bg-white/80 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {/* Top bar of address card */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center">
                            {index + 1}
                          </span>
                          <span className="font-bold text-slate-800 text-xs">
                            {addr.title || `Endereço ${index + 1}`}
                          </span>
                          {addr.isDefault && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 border border-blue-200">
                              <Star className="w-3 h-3 fill-blue-600" />
                              Endereço Principal
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {!addr.isDefault && (
                            <button
                              type="button"
                              onClick={() => handleSetDefaultAddress(index)}
                              className="text-[11px] font-medium text-slate-600 hover:text-blue-700 px-2 py-0.5 rounded hover:bg-blue-50 transition-colors"
                            >
                              Tornar Principal
                            </button>
                          )}
                          {addresses.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAddress(index)}
                              className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2 py-0.5 rounded transition-colors flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remover
                            </button>
                          )}
                        </div>
                      </div>

                      {/* TÍTULO DE REFERÊNCIA DO ENDEREÇO */}
                      <div className="space-y-2 mb-3">
                        <label className="block text-slate-700 font-semibold text-[11px]">
                          Título de Referência do Endereço *
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            required
                            placeholder={personType === 'PJ' ? 'Ex: Sede Principal, Filial Zona Sul, Obra Alphaville' : 'Ex: Residência Principal, Chácara de Lazer, Consultório'}
                            value={addr.title}
                            onChange={(e) => handleUpdateAddressField(index, 'title', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:bg-white focus:ring-2 focus:ring-blue-500"
                          />

                          {/* Sugestões rápidas de títulos */}
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] text-slate-400 mr-1">Sugestões:</span>
                            {addressTitleSuggestions.slice(0, 3).map((sug) => (
                              <button
                                key={sug}
                                type="button"
                                onClick={() => handleUpdateAddressField(index, 'title', sug)}
                                className="text-[10px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md border border-slate-200 transition-colors"
                              >
                                {sug}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* CEP com botão de busca ViaCEP individual */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end mb-3">
                        <div className="sm:col-span-2">
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">CEP</label>
                          <input
                            type="text"
                            placeholder="01001-000"
                            value={addr.cep}
                            onChange={(e) => handleUpdateAddressField(index, 'cep', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900 focus:bg-white"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={isLoadingLookup}
                          onClick={() => handleCepSearchForAddress(index)}
                          className="w-full px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg font-semibold transition-colors flex items-center justify-center gap-1.5 shadow-2xs h-[36px]"
                        >
                          Buscar CEP
                        </button>
                      </div>

                      {/* Logradouro e Número */}
                      <div className="grid grid-cols-3 gap-2 mb-2">
                        <div className="col-span-2">
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">Logradouro / Rua *</label>
                          <input
                            type="text"
                            required
                            placeholder="Avenida Paulista"
                            value={addr.street}
                            onChange={(e) => handleUpdateAddressField(index, 'street', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">Número *</label>
                          <input
                            type="text"
                            required
                            placeholder="1000"
                            value={addr.number}
                            onChange={(e) => handleUpdateAddressField(index, 'number', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                          />
                        </div>
                      </div>

                      {/* Complemento, Bairro, Cidade, UF */}
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-2">
                        <div>
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">Complemento</label>
                          <input
                            type="text"
                            placeholder="Apto 101 / Galpão 3"
                            value={addr.complement || ''}
                            onChange={(e) => handleUpdateAddressField(index, 'complement', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">Bairro *</label>
                          <input
                            type="text"
                            required
                            placeholder="Bela Vista"
                            value={addr.neighborhood}
                            onChange={(e) => handleUpdateAddressField(index, 'neighborhood', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">Cidade *</label>
                          <input
                            type="text"
                            required
                            placeholder="São Paulo"
                            value={addr.city}
                            onChange={(e) => handleUpdateAddressField(index, 'city', e.target.value)}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1 font-medium text-[11px]">UF *</label>
                          <input
                            type="text"
                            required
                            placeholder="SP"
                            maxLength={2}
                            value={addr.state}
                            onChange={(e) => handleUpdateAddressField(index, 'state', e.target.value.toUpperCase())}
                            className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg uppercase text-slate-900 focus:bg-white"
                          />
                        </div>
                      </div>

                      {/* Ponto de Referência / Instruções Técnicas */}
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium text-[11px]">
                          Ponto de Referência / Instruções de Acesso para Equipe Técnica
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: Portaria lateral 2, aquecedor solar no telhado do fundo, chave na guarita..."
                          value={addr.referencePoint || ''}
                          onChange={(e) => handleUpdateAddressField(index, 'referencePoint', e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* OBSERVAÇÕES GERAIS DO CLIENTE */}
              <div>
                <label className="block text-slate-700 mb-1 font-semibold">Observações Gerais do Cliente</label>
                <textarea
                  rows={2}
                  placeholder="Ex: Cliente prefere atendimento no período da manhã; contrato de manutenção preventiva..."
                  value={cNotes}
                  onChange={(e) => setCNotes(e.target.value)}
                  className="w-full p-2 bg-white border border-slate-300 rounded-lg text-slate-900"
                />
              </div>

              {/* Botões do Rodapé */}
              <div className="pt-3 border-t border-[#d8d8d8] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsClientModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#363739] bg-[#f4f5f6] hover:bg-[#d8d8d8] rounded-lg transition-colors border border-[#d8d8d8]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 text-xs font-bold text-white bg-[#53383e] hover:bg-[#432c32] rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  {editingClientId ? 'Atualizar Cliente' : 'Salvar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PARA VISUALIZAR TODOS OS ENDEREÇOS DE UM CLIENTE */}
      {viewAddressesClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl p-6 border border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-100 text-blue-700 rounded-xl">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    Endereços de {viewAddressesClient.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Locais e referências registradas para este cliente ({viewAddressesClient.personType || 'PJ/PF'}).
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setViewAddressesClient(null)} 
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 mt-4">
              {(viewAddressesClient.addresses || [
                {
                  id: 'def',
                  title: 'Endereço Principal',
                  isDefault: true,
                  cep: viewAddressesClient.cep,
                  street: viewAddressesClient.street,
                  number: viewAddressesClient.number,
                  complement: viewAddressesClient.complement,
                  neighborhood: viewAddressesClient.neighborhood,
                  city: viewAddressesClient.city,
                  state: viewAddressesClient.state,
                  referencePoint: ''
                }
              ]).map((addr, idx) => (
                <div 
                  key={addr.id || idx}
                  className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      {addr.title}
                    </span>
                    {addr.isDefault && (
                      <span className="text-[9px] font-bold uppercase tracking-wider bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full border border-blue-200">
                        Principal
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-700 font-medium">
                    {addr.street}, {addr.number} {addr.complement ? `(${addr.complement})` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {addr.neighborhood} - {addr.city}/{addr.state} • CEP {addr.cep}
                  </div>
                  {addr.referencePoint && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 p-1.5 rounded border border-amber-200 mt-2">
                      <span className="font-semibold">Ponto de Referência:</span> {addr.referencePoint}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-slate-200 mt-4 flex justify-between items-center">
              <button
                type="button"
                onClick={() => {
                  const target = viewAddressesClient;
                  setViewAddressesClient(null);
                  handleOpenEdit(target);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Editar / Adicionar Endereços
              </button>

              <button
                type="button"
                onClick={() => setViewAddressesClient(null)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Importação CSV / Excel */}
      {isCsvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-6 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Importação em Lote de Clientes (CSV / Excel)</h3>
                  <p className="text-[11px] text-slate-500">
                    Envie planilhas .CSV, .TXT, .XLSX ou .XLS — aceita colunas exportadas pelo próprio sistema ou de outros ERPs.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsCsvModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
                aria-label="Fechar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs mt-4">
              {/* Upload + Modelo */}
              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 bg-white border border-slate-200 rounded-lg text-blue-600 shrink-0">
                    <FileUp className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">
                      {csvFileName ? `Arquivo carregado: ${csvFileName}` : 'Selecione sua planilha de clientes'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Detecta automaticamente delimitador (; ou ,), acentuação Windows/UTF-8 e nomes das colunas.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.txt,.xlsx,.xls"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    disabled={isReadingCsvFile}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {isReadingCsvFile ? 'Lendo...' : 'Selecionar Arquivo'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCsvTemplate}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar Modelo
                  </button>
                </div>
              </div>

              {/* Política de duplicados */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-white border border-slate-200">
                <div>
                  <p className="font-semibold text-slate-800">Tratamento de clientes duplicados</p>
                  <p className="text-[11px] text-slate-500">Compara CPF/CNPJ (ou Nome + Telefone) com sua base atual.</p>
                </div>
                <select
                  value={csvDuplicatePolicy}
                  onChange={(e) => setCsvDuplicatePolicy(e.target.value as ClientDuplicatePolicy)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                >
                  <option value="skip">Ignorar duplicados (recomendado)</option>
                  <option value="update">Atualizar dados dos existentes</option>
                  <option value="allow">Importar tudo como novo</option>
                </select>
              </div>

              {/* Textarea para colar ou revisar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-700">
                    Conteúdo da planilha (você também pode colar diretamente abaixo)
                  </label>
                  {csvContent && (
                    <button
                      type="button"
                      onClick={() => {
                        setCsvContent('');
                        setCsvFileName('');
                        setCsvResult(null);
                      }}
                      className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <textarea
                  rows={6}
                  value={csvContent}
                  onChange={(e) => {
                    setCsvContent(e.target.value);
                    setCsvResult(null);
                  }}
                  placeholder={`Nome;Documento;Telefone;Email;CEP;Rua;Numero;Bairro;Cidade;UF;Tipo_Cliente\nCondomínio Solar das Águas;33.444.555/0001-88;(11) 94444-5555;contato@empresa.com;04538-132;Rua Tabapuã;145;Itaim Bibi;São Paulo;SP;Varejo`}
                  className="w-full p-2.5 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              {/* Pré-visualização em tempo real */}
              {csvPreview && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                      {csvPreview.validRows.length} novo(s)
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                      {csvPreview.duplicateRows.length} duplicado(s)
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                      {csvPreview.errors.length} erro(s)
                    </span>
                    <span className="text-slate-500 font-normal ml-auto">
                      Delimitador: <strong className="text-slate-700">{csvPreview.delimiter === '\t' ? 'TAB' : csvPreview.delimiter}</strong>
                      {csvPreview.hasHeader ? ' · Cabeçalho detectado' : ' · Sem cabeçalho'}
                    </span>
                  </div>

                  {csvPreview.errors.length > 0 && (
                    <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2 space-y-0.5">
                      <p className="font-semibold">Linhas com problema (serão ignoradas):</p>
                      {csvPreview.errors.slice(0, 5).map((err, idx) => (
                        <p key={`${err.rowNumber}-${idx}`}>
                          Linha {err.rowNumber}: {err.reason}
                        </p>
                      ))}
                      {csvPreview.errors.length > 5 && (
                        <p className="text-rose-600">... e mais {csvPreview.errors.length - 5} linha(s).</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Banner de resultado (verde sucesso / vermelho erro) */}
              {csvResult && (
                <div
                  className={`p-3 rounded-lg font-semibold border flex items-center gap-2 ${
                    csvResult.success
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  {csvResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{csvResult.message}</span>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCsvModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleProcessCsv}
                  disabled={!csvContent.trim() || isReadingCsvFile}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  Importar Clientes
                  {csvPreview && (csvPreview.validRows.length > 0 || (csvDuplicatePolicy !== 'skip' && csvPreview.duplicateRows.length > 0))
                    ? ` (${
                        csvDuplicatePolicy === 'skip'
                          ? csvPreview.validRows.length
                          : csvPreview.validRows.length + csvPreview.duplicateRows.length
                      })`
                    : ''}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
