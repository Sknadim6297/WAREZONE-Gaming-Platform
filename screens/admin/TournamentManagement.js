import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Switch,
  Alert,
  Platform,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import SimpleSelect from '../../components/SimpleSelect';
import { COLORS } from '../../styles/theme';
import { tournamentService, tournamentManagementService, gameService, uploadImageFile, mapService } from '../../services/api';
import { resolveMediaUrl } from '../../utils/resolveMediaUrl';
import { getPrizeBreakdown, buildPrizesForCategory, getCustomWinnerPrize, getMatchStructure, toPlayerMatchLabel } from '../../utils/tournamentHelpers';
import { ensureMediaLibraryPermission, launchImageLibrary } from '../../utils/imagePicker';
import { sortBySortOrder } from '../../utils/sortBySortOrder';
import WebSafeDateTimePicker from '../../components/WebSafeDateTimePicker';
import Toast from '../../components/Toast';

const GAME_MODES = [
  { label: 'Solo', value: 'solo', teamSize: 1 },
  { label: 'Duo', value: 'duo', teamSize: 2 },
  { label: 'Squad', value: 'squad', teamSize: 4 },
  { label: 'Team', value: 'team', teamSize: 4 },
];

const CUSTOM_GAME_MODES = [
  { label: 'Solo', value: 'solo', teamSize: 1 },
  { label: 'Duo', value: 'duo', teamSize: 2 },
  { label: 'Squad', value: 'squad', teamSize: 4 },
  { label: 'Team', value: 'team', teamSize: 4 },
];

const MODE_MAX_PLAYERS = {
  solo: 50,
  duo: 50,
  squad: 50,
  team: 50,
};

const TOURNAMENT_CATEGORIES = [
  { label: 'Battle Royale', value: 'battle_royale', description: 'Full map · Solo / Duo / Squad / Team · up to 50 slots · per-kill rewards' },
  { label: 'Clash Squad', value: 'custom', description: 'Team vs team · Solo / Duo / Squad / Team · entry fee per player · captain pays roster total · no kill rewards' },
];

const MATCH_STATUSES = [
  { label: 'Draft', value: 'draft' },
  { label: 'Upcoming', value: 'upcoming' },
  { label: 'Ongoing', value: 'ongoing' },
  { label: 'Completed', value: 'completed' },
];

const STATUS_LABELS = {
  draft: 'DRAFT',
  upcoming: 'UPCOMING',
  incoming: 'UPCOMING',
  ongoing: 'ONGOING',
  live: 'ONGOING',
  locked: 'UPCOMING',
  completed: 'COMPLETED',
  result_published: 'COMPLETED',
  cancelled: 'CANCELLED',
};

const TournamentManagement = ({ navigation }) => {
  const [games, setGames] = useState([]);
  const [gameModes, setGameModes] = useState([]);
  const [availableMaps, setAvailableMaps] = useState([{ label: 'Bermuda', value: 'Bermuda' }]);
  const [tournaments, setTournaments] = useState([]);
  const [selectedGame, setSelectedGame] = useState(null);
  const [selectedGameMode, setSelectedGameMode] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [actionTarget, setActionTarget] = useState(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingTournament, setEditingTournament] = useState(null);
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [showWinnersModal, setShowWinnersModal] = useState(false);
  const [showResultsModal, setShowResultsModal] = useState(false);
  const [selectedTournamentForRoom, setSelectedTournamentForRoom] = useState(null);
  const [selectedTournamentForWinners, setSelectedTournamentForWinners] = useState(null);
  const [selectedTournamentForResults, setSelectedTournamentForResults] = useState(null);
  const [tournamentParticipants, setTournamentParticipants] = useState([]);
  const [resultEntries, setResultEntries] = useState([]);
  const [resultScreenshotUrl, setResultScreenshotUrl] = useState('');
  const [resultsPreview, setResultsPreview] = useState([]);
  const [resultsLeaderboard, setResultsLeaderboard] = useState(null);
  const [uploadingResult, setUploadingResult] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);
  const [roomForm, setRoomForm] = useState({
    roomId: '',
    roomPassword: '',
    showRoomCredentials: false,
  });
  const [winnersForm, setWinnersForm] = useState({
    firstPlace: null,
    secondPlace: null,
    thirdPlace: null,
  });
  const [toast, setToast] = useState({ visible: false, message: '', type: 'error' });

  // Form states
  const [form, setForm] = useState({
    name: '',
    description: '',
    game: '',
    gameMode: '',
    tournamentType: 'battle_royale',
    category: 'battle_royale',
    status: 'draft',
    statusOverride: false,
    mode: 'solo',
    map: 'Bermuda',
    rulesText: '',
    bannerTitle: '',
    bannerImage: '',
    entryFee: '',
    prizePool: '',
    perKill: '',
    maxParticipants: '50',
    maxTeams: '',
    startDate: new Date(),
    endDate: null,
    minimumBalance: '',
    roomId: '',
    roomPassword: '',
    showRoomCredentials: false,
    killRewardEnabled: true,
    teamSize: 1,
  });

  // Update team size based on mode / custom match rules
  useEffect(() => {
    const isCustom = (form.category || form.tournamentType) === 'custom';
    if (isCustom) {
      const customMode =
        form.mode === 'team'
          ? 'team'
          : form.mode === 'squad'
            ? 'squad'
            : form.mode === 'duo'
              ? 'duo'
              : 'solo';
      const perTeam =
        customMode === 'squad' || customMode === 'team' ? 4 : customMode === 'duo' ? 2 : 1;
      const nextMax = String(perTeam * 2);
      setForm((prev) => {
        if (
          prev.mode === customMode &&
          prev.teamSize === perTeam &&
          String(prev.maxTeams) === '2' &&
          String(prev.maxParticipants) === nextMax
        ) {
          return prev;
        }
        return {
          ...prev,
          mode: customMode,
          teamSize: perTeam,
          maxTeams: '2',
          maxParticipants: nextMax,
        };
      });
      return;
    }
    const suggestedMaxPlayers = MODE_MAX_PLAYERS[form.mode] || 50;
    const teamSize = form.mode === 'solo' ? 1 : form.mode === 'duo' ? 2 : 4;
    const maxTeams =
      form.mode === 'solo'
        ? suggestedMaxPlayers
        : Math.floor(suggestedMaxPlayers / teamSize);
    setForm((prev) => {
      if (isEditMode) {
        if (prev.teamSize === teamSize) return prev;
        return { ...prev, teamSize };
      }
      if (
        prev.teamSize === teamSize &&
        String(prev.maxParticipants) === String(suggestedMaxPlayers) &&
        String(prev.maxTeams) === String(maxTeams)
      ) {
        return prev;
      }
      return {
        ...prev,
        teamSize,
        maxParticipants: String(suggestedMaxPlayers),
        maxTeams: String(maxTeams),
      };
    });
  }, [form.mode, form.category, form.tournamentType, isEditMode]);

  useEffect(() => {
    fetchGames();
    fetchMaps();
  }, []);

  useEffect(() => {
    if (selectedGame) {
      fetchGameModes(selectedGame);
    }
  }, [selectedGame]);

  useEffect(() => {
    if (selectedGameMode) {
      fetchTournaments();
    }
  }, [selectedGameMode]);

  const fetchMaps = async () => {
    try {
      const data = await mapService.getList();
      const options = (Array.isArray(data) ? data : []).map((m) => ({
        label: m.name,
        value: m.name,
      }));
      if (options.length) {
        setAvailableMaps(options);
        setForm((prev) => ({
          ...prev,
          map: options.some((o) => o.value === prev.map) ? prev.map : options[0].value,
        }));
      }
    } catch (error) {
      console.warn('Failed to load maps:', error.message);
    }
  };

  const fetchGames = async () => {
    try {
      setLoading(true);
      const data = await gameService.getAllGames();
      setGames(data);
    } catch (error) {
      showToast(error.message || 'Failed to fetch games', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchGameModes = async (gameId) => {
    try {
      const data = await gameService.getGameModes(gameId);
      setGameModes(sortBySortOrder(Array.isArray(data) ? data : []));
    } catch (error) {
      showToast(error.message || 'Failed to fetch game modes', 'error');
    }
  };

  const fetchTournaments = async () => {
    try {
      setLoading(true);
      const data = await tournamentService.getTournamentsByGameMode(selectedGameMode);
      setTournaments(data);
    } catch (error) {
      showToast(error.message || 'Failed to fetch tournaments', 'error');
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchGames();
    if (selectedGameMode) {
      await fetchTournaments();
    }
    setRefreshing(false);
  };

  const showToast = (message, type = 'error') => {
    setToast({ visible: true, message, type });
  };

  const hideToast = () => {
    setToast({ visible: false, message: '', type: 'error' });
  };

  const handleInputChange = (field, value) => {
    setForm(prev => ({ 
      ...prev, 
      [field]: value,
      // Update teamSize when mode changes
      ...(field === 'mode' && { teamSize: GAME_MODES.find(m => m.value === value)?.teamSize || 1 })
    }));
  };

  const formatDateForDisplay = (date) => {
    if (!date) return 'Select Date';
    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const formatTimeForDisplay = (date) => {
    if (!date) return 'Select Time';
    return date.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const getTeamSizeFromMode = (mode) => {
    if (mode === 'duo') return 2;
    if (mode === 'squad' || mode === 'team') return 4;
    return 1;
  };

  const getMaxPlayerCount = () => {
    const isCustom =
      (form.category || form.tournamentType) === 'custom' ||
      (form.category || form.tournamentType) === 'custom_match';
    const teamSize = form.teamSize || getTeamSizeFromMode(form.mode);
    if (isCustom) return teamSize * 2;
    return parseInt(form.maxParticipants, 10) || 50;
  };

  const getPayingUnits = () => {
    const isCustom =
      (form.category || form.tournamentType) === 'custom' ||
      (form.category || form.tournamentType) === 'custom_match';
    if (isCustom) return 2;
    const maxParticipants = parseInt(form.maxParticipants, 10) || 50;
    if (form.mode === 'solo') return maxParticipants;
    return Math.floor(maxParticipants / (form.teamSize || getTeamSizeFromMode(form.mode)));
  };

  const calculateTotalPrizePool = () => {
    if (form.prizePool) return parseFloat(form.prizePool) || 0;
    const feePerPlayer = parseFloat(form.entryFee) || 0;
    const isCustom =
      (form.category || form.tournamentType) === 'custom' ||
      (form.category || form.tournamentType) === 'custom_match';
    const teamSize = form.teamSize || getTeamSizeFromMode(form.mode);
    const maxPlayers = isCustom
      ? teamSize * 2
      : parseInt(form.maxParticipants, 10) || 50;
    const totalCollection = feePerPlayer * maxPlayers;
    return Math.floor(totalCollection * 0.9);
  };

  const calculateRecommendedRewards = () => {
    const totalPrize = calculateTotalPrizePool();
    return getPrizeBreakdown(totalPrize);
  };

  const getGameImage = (game) => {
    if (game?.image) {
      return { uri: game.image };
    }
    // Default Free Fire image
    return require('../../assets/images/1e84951ea4e43a94485c30851c151ad2.jpg');
  };

  const getModeImage = (mode) => {
    if (mode?.image) {
      return { uri: resolveMediaUrl(mode.image) };
    }
    // Default mode icon
    return null;
  };

  const normalizeStatus = (status) => {
    if (status === 'incoming' || status === 'locked') return 'upcoming';
    if (status === 'live') return 'ongoing';
    return status || 'draft';
  };

  const getTournamentStatus = (tournament) =>
    normalizeStatus(tournament?.lifecycleStatus || tournament?.status || 'draft');

  const openCreateModal = () => {
    setIsEditMode(false);
    setEditingTournament(null);
    resetForm();
    setShowCreateModal(true);
  };

  const openEditModal = (tournament) => {
    setIsEditMode(true);
    setEditingTournament(tournament);
    setSelectedGame(tournament.game?._id || tournament.game);
    setSelectedGameMode(tournament.gameMode?._id || tournament.gameMode);
    setForm({
      name: tournament.name || '',
      description: tournament.description || '',
      game: tournament.game?._id || tournament.game || '',
      gameMode: tournament.gameMode?._id || tournament.gameMode || '',
      tournamentType: tournament.category || tournament.tournamentType || 'battle_royale',
      category: tournament.category || tournament.tournamentType || 'battle_royale',
      status: getTournamentStatus(tournament),
      statusOverride: Boolean(tournament.statusOverride),
      mode: tournament.mode || 'solo',
      map: tournament.map || 'Bermuda',
      rulesText: Array.isArray(tournament.rules)
        ? tournament.rules.join('\n')
        : (tournament.rules || ''),
      bannerTitle: tournament.bannerTitle || '',
      bannerImage: tournament.bannerImage || '',
      entryFee: tournament.entryFee?.toString() || '',
      prizePool: tournament.prizePool?.toString() || '',
      perKill: tournament.perKill?.toString() || '',
      maxParticipants: tournament.maxParticipants?.toString() || '50',
      maxTeams: tournament.maxTeams?.toString() || '',
      startDate: tournament.startDate ? new Date(tournament.startDate) : new Date(),
      endDate: tournament.endDate ? new Date(tournament.endDate) : null,
      minimumBalance: tournament.minimumBalance?.toString() || '',
      roomId: tournament.roomId || '',
      roomPassword: tournament.roomPassword || '',
      showRoomCredentials: Boolean(tournament.showRoomCredentials),
      killRewardEnabled: (tournament.category || 'battle_royale') !== 'custom',
      teamSize: tournament.teamSize || (tournament.mode === 'duo' ? 2 : tournament.mode === 'squad' ? 4 : 1),
    });
    setShowCreateModal(true);
  };

  const closeFormModal = () => {
    setShowCreateModal(false);
    setIsEditMode(false);
    setEditingTournament(null);
    resetForm();
  };

  const handleSaveTournament = async () => {
    // Check if game and game mode are selected first
    if (!selectedGame) {
      showToast('Please select a game first', 'error');
      return;
    }
    
    if (!selectedGameMode) {
      showToast('Please select a game mode first', 'error');
      return;
    }

    // Validate required form fields
    const missingFields = [];
    if (!form.name.trim()) missingFields.push('Tournament Name');
    if (!form.startDate) missingFields.push('Start Date');
    if (!form.maxParticipants.trim()) missingFields.push('Max Players');
    
    if (missingFields.length > 0) {
      showToast(`Missing required fields: ${missingFields.join(', ')}`, 'error');
      return;
    }

    try {
      const isStatusChanged = isEditMode
        ? getTournamentStatus(editingTournament) !== form.status
        : false;
      const statusOverride = isEditMode
        ? Boolean(form.statusOverride || isStatusChanged)
        : false;

      const tournamentData = {
        name: form.name,
        description: form.description,
        game: selectedGame,
        gameMode: selectedGameMode,
        category: form.category || form.tournamentType || 'battle_royale',
        status: isEditMode ? form.status : 'draft',
        lifecycleStatus: isEditMode ? form.status : 'draft',
        statusOverride,
        mode: form.mode,
        map: form.map,
        rules: form.rulesText.trim()
          ? form.rulesText.split('\n').map((r) => r.trim()).filter(Boolean)
          : [],
        bannerTitle: form.bannerTitle?.trim() || '',
        bannerImage: form.bannerImage || '',
        entryFee: parseFloat(form.entryFee) || 0,
        prizePool: parseFloat(form.prizePool) || calculateTotalPrizePool() || 0,
        perKill: (form.category || form.tournamentType) === 'custom' ? 0 : (parseFloat(form.perKill) || 0),
        maxParticipants:
          (form.category || form.tournamentType) === 'custom'
            ? (form.mode === 'squad' ? 4 : form.mode === 'duo' ? 2 : 1) * 2
            : 50,
        maxTeams:
          (form.category || form.tournamentType) === 'custom'
            ? 2
            : form.mode === 'solo'
              ? 50
              : Math.floor(50 / (form.teamSize || (form.mode === 'duo' ? 2 : 4))),
        minimumBalance: parseFloat(form.minimumBalance) || parseFloat(form.entryFee) || 0,
        startDate: form.startDate.toISOString(),
        endDate: form.endDate ? form.endDate.toISOString() : null,
        roomId: form.roomId,
        roomPassword: form.roomPassword,
        showRoomCredentials: form.showRoomCredentials,
        killRewardEnabled: (form.category || form.tournamentType) !== 'custom',
        prizes: buildPrizesForCategory(
          form.category || form.tournamentType,
          parseFloat(form.prizePool) || calculateTotalPrizePool() || 0
        ),
        teamSize: form.teamSize,
      };

      let savedTournament = null;
      if (isEditMode && editingTournament?._id) {
        const res = await tournamentService.updateTournament(editingTournament._id, tournamentData);
        savedTournament = res?.tournament || editingTournament;
        showToast('Tournament updated successfully!', 'success');
      } else {
        const res = await tournamentService.createTournament(tournamentData);
        savedTournament = res?.tournament;
        showToast('Tournament created successfully!', 'success');
      }

      // Custom Match: keep PrizeDistribution as winner-only (100% of pool)
      const savedId = savedTournament?._id || editingTournament?._id;
      const isCustom =
        (form.category || form.tournamentType) === 'custom' ||
        (form.category || form.tournamentType) === 'custom_match';
      if (savedId && isCustom) {
        const winnerPrize = getCustomWinnerPrize(tournamentData.prizePool);
        try {
          await tournamentManagementService.savePrizeDistribution(savedId, {
            winnerPrize,
            runnerUpPrize: 0,
          });
        } catch (e) {
          console.warn('Prize distribution sync failed:', e?.message);
        }
      }

      closeFormModal();
      fetchTournaments();
    } catch (error) {
      showToast(error.message || 'Failed to save tournament', 'error');
    }
  };

  const resetForm = () => {
    setForm({
      name: '',
      description: '',
      game: '',
      gameMode: '',
      tournamentType: 'battle_royale',
      category: 'battle_royale',
      status: 'draft',
      statusOverride: false,
      mode: 'solo',
      map: 'Bermuda',
      rulesText: '',
      bannerTitle: '',
      bannerImage: '',
      entryFee: '',
      prizePool: '',
      perKill: '',
      maxParticipants: '50',
      maxTeams: '',
      startDate: new Date(),
      endDate: null,
      minimumBalance: '',
      roomId: '',
      roomPassword: '',
      showRoomCredentials: false,
      killRewardEnabled: true,
      teamSize: 1,
    });
    setShowStartDatePicker(false);
    setShowEndDatePicker(false);
  };

  const handleDeleteTournament = (tournament) => {
    Alert.alert(
      'Delete Tournament',
      `Are you sure you want to delete "${tournament.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Delete', 
          style: 'destructive', 
          onPress: () => deleteTournament(tournament._id) 
        },
      ]
    );
  };

  const deleteTournament = async (tournamentId) => {
    try {
      await tournamentService.deleteTournament(tournamentId);
      showToast('Tournament deleted successfully!', 'success');
      fetchTournaments();
    } catch (error) {
      showToast(error.message || 'Failed to delete tournament', 'error');
    }
  };

  

  const handleManageRoom = (tournament) => {
    setSelectedTournamentForRoom(tournament);
    setRoomForm({
      roomId: tournament.roomId || '',
      roomPassword: tournament.roomPassword || '',
      showRoomCredentials: tournament.showRoomCredentials || false,
    });
    setShowRoomModal(true);
  };

  const handleLockToggle = async (tournament) => {
    try {
      const newLockedState = !tournament.locked;
      const action = newLockedState ? 'lock' : 'unlock';
      
      Alert.alert(
        `${action.charAt(0).toUpperCase() + action.slice(1)} Tournament`,
        `Are you sure you want to ${action} "${tournament.name}"? ${newLockedState ? 'Users will not be able to join.' : 'Users will be able to join again.'}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: action.toUpperCase(),
            onPress: async () => {
              try {
                await tournamentService.lockTournament(tournament._id, newLockedState);
                showToast(`Tournament ${action}ed successfully!`, 'success');
                fetchTournaments();
              } catch (error) {
                showToast(error.message || `Failed to ${action} tournament`, 'error');
              }
            },
          },
        ]
      );
    } catch (error) {
      showToast(error.message || 'Failed to toggle lock', 'error');
    }
  };

  const handleSaveRoomCredentials = async () => {
    if (!selectedTournamentForRoom) return;
    
    try {
      await tournamentService.setRoomDetails(
        selectedTournamentForRoom._id,
        roomForm.roomId,
        roomForm.roomPassword,
        roomForm.showRoomCredentials
      );
      showToast('Room credentials updated successfully!', 'success');
      setShowRoomModal(false);
      fetchTournaments(); // Refresh the list
    } catch (error) {
      showToast(error.message || 'Failed to update room credentials', 'error');
    }
  };

  const handleDeclarWinners = async (tournament) => {
    try {
      // Fetch tournament participants
      const participantsData = await tournamentService.getTournamentParticipants(tournament._id);
      // Ensure data is an array - handle if it's wrapped in an object
      const participants = Array.isArray(participantsData) ? participantsData : (participantsData?.data || participantsData?.participants || []);
      const joinedParticipants = participants.filter(p => (p.status || 'joined') === 'joined');
      setTournamentParticipants(joinedParticipants);
      setSelectedTournamentForWinners(tournament);
      setWinnersForm({ firstPlace: null, secondPlace: null, thirdPlace: null });
      setShowWinnersModal(true);
    } catch (error) {
      showToast(error.message || 'Failed to load participants', 'error');
    }
  };

  const handleManageResults = async (tournament) => {
    try {
      const participantsData = await tournamentService.getTournamentParticipants(tournament._id);
      const participants = Array.isArray(participantsData) ? participantsData : (participantsData?.data || participantsData?.participants || []);
      const joinedParticipants = participants.filter(p => (p.status || 'joined') === 'joined');
      setTournamentParticipants(joinedParticipants);
      setSelectedTournamentForResults(tournament);
      setResultEntries(
        joinedParticipants.map(p => ({
          userId: p.userId,
          name: p.username || p.gamingUsername || p.email || 'Player',
          kills: '',
          rank: '',
          teamId: p.teamName || '',
        }))
      );
      setResultScreenshotUrl('');
      setResultsPreview([]);
      setResultsLeaderboard(null);
      setShowResultsModal(true);
    } catch (error) {
      showToast(error.message || 'Failed to load participants', 'error');
    }
  };

  const pickBannerImage = async () => {
    try {
      const allowed = await ensureMediaLibraryPermission();
      if (!allowed) {
        showToast('Permission to access gallery is required', 'error');
        return;
      }

      const result = await launchImageLibrary({
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.85,
      });

      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      setUploadingBanner(true);
      const uploadResult = await uploadImageFile(asset.uri, {
        file: asset.file,
        fileName: asset.fileName || asset.name,
      });
      setForm((prev) => ({ ...prev, bannerImage: uploadResult.path || uploadResult.url }));
      showToast('Banner image uploaded', 'success');
    } catch (error) {
      showToast(error.message || 'Failed to upload banner', 'error');
    } finally {
      setUploadingBanner(false);
    }
  };

  const pickResultScreenshot = async () => {
    try {
      const allowed = await ensureMediaLibraryPermission();
      if (!allowed) {
        showToast('Permission to access gallery is required', 'error');
        return;
      }

      const result = await launchImageLibrary({
        allowsEditing: true,
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      setUploadingResult(true);
      const uploadResult = await uploadImageFile(asset.uri, {
        file: asset.file,
        fileName: asset.fileName || asset.name,
      });
      setResultScreenshotUrl(uploadResult.path || uploadResult.url);
      showToast('Result screenshot uploaded', 'success');
    } catch (error) {
      showToast(error.message || 'Failed to upload screenshot', 'error');
    } finally {
      setUploadingResult(false);
    }
  };

  const updateResultEntry = (index, field, value) => {
    setResultEntries(prev => prev.map((entry, i) => (
      i === index ? { ...entry, [field]: value } : entry
    )));
  };

  const getParticipantName = (userId) => {
    const match = tournamentParticipants.find(p => p.userId === userId);
    if (!match) return userId;
    return match.username || match.gamingUsername || match.email || userId;
  };

  const handlePublishResults = async () => {
    if (!selectedTournamentForResults) return;
    try {
      await tournamentService.publishResults(selectedTournamentForResults._id);
      showToast('Results published — leaderboard is now live', 'success');
      setShowResultsModal(false);
      fetchTournaments();
    } catch (error) {
      showToast(error.message || 'Failed to publish results', 'error');
    }
  };

  const handleCalculateResults = async () => {
    if (!selectedTournamentForResults) return;

    const missingRank = resultEntries.some(entry => !entry.rank || parseInt(entry.rank, 10) <= 0);
    if (missingRank) {
      showToast('Please assign a position/rank to every joined player', 'error');
      return;
    }

    const ranks = resultEntries.map((e) => parseInt(e.rank, 10));
    if (new Set(ranks).size !== ranks.length) {
      showToast('Duplicate rank numbers are not allowed', 'error');
      return;
    }
    if (ranks.filter((r) => r === 1).length !== 1) {
      showToast('Exactly one player must be Position #1', 'error');
      return;
    }

    const isBR = (selectedTournamentForResults.category || 'battle_royale') === 'battle_royale';

    try {
      const payload = {
        screenshotUrl: resultScreenshotUrl || null,
        results: resultEntries.map(entry => ({
          userId: entry.userId,
          teamId: entry.teamId?.trim() || null,
          kills: isBR ? parseInt(entry.kills, 10) || 0 : 0,
          rank: parseInt(entry.rank, 10) || 0,
        })),
      };

      const response = await tournamentService.submitResults(selectedTournamentForResults._id, payload);
      setResultsPreview(response.results || []);
      setResultsLeaderboard(response.leaderboard || null);
      showToast('Results calculated', 'success');
    } catch (error) {
      showToast(error.message || 'Failed to calculate results', 'error');
    }
  };

  const handleDistributeRewards = async () => {
    if (!selectedTournamentForResults) return;

    Alert.alert(
      'Distribute Rewards?',
      'This will credit rewards to player wallets. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          style: 'destructive',
          onPress: async () => {
            try {
              await tournamentService.distributeRewards(selectedTournamentForResults._id);
              showToast('Rewards distributed', 'success');
              setShowResultsModal(false);
              fetchTournaments();
            } catch (error) {
              showToast(error.message || 'Failed to distribute rewards', 'error');
            }
          },
        },
      ]
    );
  };

  const handleSaveWinners = async () => {
    if (!selectedTournamentForWinners) return;

    if (!winnersForm.firstPlace) {
      showToast('Please select 1st place winner', 'error');
      return;
    }

    try {
      const winners = [];
      
      // Find participant objects from selectedParticipants
      const findParticipantById = (participantId) => {
        return tournamentParticipants.find(p => p._id === participantId);
      };

      if (winnersForm.firstPlace) {
        const participant = findParticipantById(winnersForm.firstPlace);
        if (participant) {
          winners.push({
            position: 1,
            userId: participant.user?._id || participant.userId,
            reward: selectedTournamentForWinners.prizes?.first || 0,
          });
        }
      }
      if (winnersForm.secondPlace) {
        const participant = findParticipantById(winnersForm.secondPlace);
        if (participant) {
          winners.push({
            position: 2,
            userId: participant.user?._id || participant.userId,
            reward: selectedTournamentForWinners.prizes?.second || 0,
          });
        }
      }
      if (winnersForm.thirdPlace) {
        const participant = findParticipantById(winnersForm.thirdPlace);
        if (participant) {
          winners.push({
            position: 3,
            userId: participant.user?._id || participant.userId,
            reward: selectedTournamentForWinners.prizes?.third || 0,
          });
        }
      }

      await tournamentService.setTournamentWinners(selectedTournamentForWinners._id, winners);
      
      // Auto complete tournament after setting winners
      await tournamentService.completeTournament(selectedTournamentForWinners._id);
      
      showToast('Winners declared and tournament completed!', 'success');
      setShowWinnersModal(false);
      fetchTournaments();
    } catch (error) {
      showToast(error.message || 'Failed to save winners', 'error');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.background} translucent={false} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Tournament Management</Text>
        <TouchableOpacity 
          onPress={openCreateModal}
          style={styles.addButton}
          disabled={!selectedGameMode}
        >
          <MaterialCommunityIcons name="plus" size={24} color={selectedGameMode ? COLORS.white : COLORS.gray} />
        </TouchableOpacity>
      </View>

      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Game Selection */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Select Game</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gameList}>
            {games.map(game => (
              <TouchableOpacity
                key={game._id}
                style={[
                  styles.gameCard,
                  selectedGame === game._id && styles.gameCardSelected
                ]}
                onPress={() => {
                  setSelectedGame(game._id);
                  setSelectedGameMode(null);
                  setTournaments([]);
                }}
              >
                <View style={styles.gameImageContainer}>
                  <Image 
                    source={getGameImage(game)}
                    style={styles.gameImage}
                    defaultSource={require('../../assets/images/1e84951ea4e43a94485c30851c151ad2.jpg')}
                  />
                </View>
                <Text style={[
                  styles.gameCardText,
                  selectedGame === game._id && styles.gameCardTextSelected
                ]}>
                  {game.name}
                </Text>
                {game.isPopular && (
                  <View style={styles.popularBadge}>
                    <MaterialCommunityIcons name="fire" size={8} color={COLORS.error} />
                    <Text style={styles.popularText}>HOT</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Game Mode Selection */}
        {selectedGame && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Select Game Mode</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gameModeList}>
              {gameModes.map(mode => (
                <TouchableOpacity
                  key={mode._id}
                  style={[
                    styles.gameModeCard,
                    selectedGameMode === mode._id && styles.gameModeCardSelected
                  ]}
                  onPress={() => setSelectedGameMode(mode._id)}
                >
                  <View style={styles.modeImageContainer}>
                    {getModeImage(mode) ? (
                      <Image 
                        source={getModeImage(mode)}
                        style={styles.modeImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <MaterialCommunityIcons 
                        name="gamepad-variant" 
                        size={28} 
                        color={selectedGameMode === mode._id ? COLORS.white : COLORS.accent} 
                      />
                    )}
                  </View>
                  <Text style={[
                    styles.gameModeCardText,
                    selectedGameMode === mode._id && styles.gameModeCardTextSelected
                  ]}>
                    {toPlayerMatchLabel(mode.name)}
                  </Text>
                  {mode.description && (
                    <Text style={styles.modeDescription}>
                      {mode.description}
                    </Text>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Tournaments */}
        {selectedGameMode && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Tournaments</Text>
              <Text style={styles.tournamentCount}>{tournaments.length} tournaments</Text>
            </View>

            {loading ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={COLORS.accent} />
                <Text style={styles.loadingText}>Loading tournaments...</Text>
              </View>
            ) : tournaments.length === 0 ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons name="trophy-outline" size={64} color={COLORS.gray} />
                <Text style={styles.emptyText}>No tournaments yet</Text>
                <Text style={styles.emptySubtext}>Create your first tournament for this game mode</Text>
              </View>
            ) : (
              tournaments.map(tournament => (
                <View key={tournament._id} style={styles.tournamentCard}>
                  <View style={styles.tournamentHeader}>
                    <View style={styles.tournamentInfo}>
                      <View style={styles.tournamentTitleRow}>
                        <Text style={styles.tournamentName}>{tournament.name}</Text>
                        {tournament.isAutoGenerated && (
                          <View style={styles.autoBadge}>
                            <Text style={styles.autoBadgeText}>AUTO</Text>
                          </View>
                        )}
                        {tournament.locked && (
                          <MaterialCommunityIcons name="lock" size={16} color="#FF8500" style={styles.lockIcon} />
                        )}
                      </View>
                      {tournament.isAutoGenerated ? (
                        <Text style={styles.tournamentGame}>
                          Daily Auto · {tournament.autoMatchId?.displayId || tournament.autoMatchId?.name || 'AUTO'}
                        </Text>
                      ) : null}
                      <Text style={styles.tournamentGame}>
                        {tournament.game?.name} - {toPlayerMatchLabel(tournament.gameMode?.name)}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, styles[`status${getTournamentStatus(tournament)}`] || styles.statusupcoming]}>
                      <Text style={styles.statusText}>
                        {STATUS_LABELS[getTournamentStatus(tournament)] || getTournamentStatus(tournament).toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.tournamentDetails}>
                    <View style={styles.detailRow}>
                      <MaterialCommunityIcons name="currency-usd" size={16} color={COLORS.accent} />
                      <Text style={styles.detailText}>Entry: ₹{tournament.entryFee}</Text>
                      {tournament.prizePool > 0 && (
                        <>
                          <MaterialCommunityIcons name="trophy" size={16} color={COLORS.accent} />
                          <Text style={styles.detailText}>Prize: ₹{tournament.prizePool}</Text>
                        </>
                      )}
                    </View>
                    <View style={styles.detailRow}>
                      {(tournament.category || 'battle_royale') === 'battle_royale' && tournament.perKill > 0 && (
                        <>
                          <MaterialCommunityIcons name="target" size={16} color={COLORS.accent} />
                          <Text style={styles.detailText}>Per Kill: ₹{tournament.perKill}</Text>
                        </>
                      )}
                      <MaterialCommunityIcons name="star" size={16} color={COLORS.accent} />
                      <Text style={styles.detailText}>
                        {(tournament.category || 'battle_royale') === 'custom' ? 'Clash Squad' : 'Battle Royale'}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <MaterialCommunityIcons name="account-group" size={16} color={COLORS.accent} />
                      <Text style={styles.detailText}>
                        {(() => {
                          const s = getMatchStructure(tournament);
                          const booked = tournament.currentParticipants || 0;
                          const cap = tournament.maxTeams || s.totalSlots;
                          return `${booked}/${cap} ${s.slotUnit === 'teams' ? 'Teams' : 'Slots'}`;
                        })()}
                      </Text>
                      <MaterialCommunityIcons name="clock-outline" size={16} color={COLORS.accent} />
                      <Text style={styles.detailText}>
                        {new Date(tournament.startDate).toLocaleDateString()}
                      </Text>
                    </View>
                    {getMatchStructure(tournament).kind === 'team_vs_team' ? (
                      <View style={styles.detailRow}>
                        <MaterialCommunityIcons name="account-multiple" size={16} color={COLORS.accent} />
                        <Text style={styles.detailText}>
                          {getMatchStructure(tournament).formatLabel} · {getMatchStructure(tournament).playersPerTeam} per team
                        </Text>
                        <MaterialCommunityIcons name="flag" size={16} color={COLORS.accent} />
                        <Text style={styles.detailText}>Max 2 teams</Text>
                      </View>
                    ) : tournament.mode !== 'solo' ? (
                      <View style={styles.detailRow}>
                        <MaterialCommunityIcons name="account-multiple" size={16} color={COLORS.accent} />
                        <Text style={styles.detailText}>
                          {tournament.mode === 'duo' ? '2' : '4'} players per team
                        </Text>
                        <MaterialCommunityIcons name="flag" size={16} color={COLORS.accent} />
                        <Text style={styles.detailText}>
                          Max {tournament.maxTeams || getMatchStructure(tournament).totalSlots} slots
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.tournamentActions}>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => navigation.navigate('TournamentDetails', { tournamentId: tournament._id })}
                    >
                      <MaterialCommunityIcons name="eye" size={16} color={COLORS.accent} />
                      <Text style={styles.actionText}>View</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.moreButton}
                      onPress={() => setActionTarget(tournament)}
                    >
                      <Text style={styles.moreText}>Actions ⋮</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <Modal visible={!!actionTarget} animationType="fade" transparent onRequestClose={() => setActionTarget(null)}>
        <TouchableOpacity style={styles.sheetOverlay} activeOpacity={1} onPress={() => setActionTarget(null)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{actionTarget?.name || 'Actions'}</Text>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              navigation.navigate('TournamentDetails', { tournamentId: t._id });
            }}>
              <Text style={styles.sheetItemText}>View Details</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => openEditModal(t), 50);
            }}>
              <Text style={styles.sheetItemText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => handleLockToggle(t), 50);
            }}>
              <Text style={styles.sheetItemText}>{actionTarget?.locked ? 'Unlock' : 'Lock'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => handleManageRoom(t), 50);
            }}>
              <Text style={styles.sheetItemText}>Manage Room</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => handleDeclarWinners(t), 50);
            }}>
              <Text style={styles.sheetItemText}>Winners</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => handleManageResults(t), 50);
            }}>
              <Text style={styles.sheetItemText}>Results</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.sheetItem, styles.sheetDanger]} onPress={() => {
              const t = actionTarget; setActionTarget(null);
              setTimeout(() => handleDeleteTournament(t), 50);
            }}>
              <Text style={styles.sheetDangerText}>Delete</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => setActionTarget(null)}>
              <Text style={styles.sheetCancel}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Create Tournament Modal */}
      <Modal visible={showCreateModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{isEditMode ? 'Edit Tournament' : 'Create Tournament'}</Text>
                <TouchableOpacity onPress={closeFormModal}>
                  <Ionicons name="close" size={24} color={COLORS.white} />
                </TouchableOpacity>
              </View>

              {/* Show selected game and mode */}
              {selectedGame && selectedGameMode && (
                <View style={styles.selectionInfo}>
                  <Text style={styles.selectionTitle}>
                    {isEditMode ? 'Editing tournament for:' : 'Creating tournament for:'}
                  </Text>
                  <View style={styles.selectionDetails}>
                    <Text style={styles.selectionText}>
                      Game: {games.find(g => g._id === selectedGame)?.name}
                    </Text>
                    <Text style={styles.selectionText}>
                      Mode: {gameModes.find(m => m._id === selectedGameMode)?.name}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.label}>Tournament Name *</Text>
                <TextInput
                  style={styles.input}
                  value={form.name}
                  onChangeText={(text) => setForm(prev => ({ ...prev, name: text }))}
                  placeholder="Enter tournament name"
                  placeholderTextColor={COLORS.gray}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Description</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={form.description}
                  onChangeText={(text) => setForm(prev => ({ ...prev, description: text }))}
                  placeholder="Enter tournament description"
                  placeholderTextColor={COLORS.gray}
                  multiline
                  numberOfLines={3}
                />
              </View>

              {/* Tournament Category */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>Tournament Category *</Text>
                <View style={styles.segmentedControl}>
                  {TOURNAMENT_CATEGORIES.map((type) => (
                    <TouchableOpacity
                      key={type.value}
                      style={[
                        styles.segmentButton,
                        (form.category || form.tournamentType) === type.value && styles.segmentButtonActive
                      ]}
                      onPress={() => {
                        handleInputChange('category', type.value);
                        handleInputChange('tournamentType', type.value);
                        if (type.value === 'custom') {
                          handleInputChange('perKill', '0');
                          handleInputChange('mode', 'solo');
                          handleInputChange('maxTeams', '2');
                          handleInputChange('maxParticipants', '2');
                          handleInputChange('teamSize', 1);
                        }
                      }}
                    >
                      <Text style={[
                        styles.segmentButtonText,
                        (form.category || form.tournamentType) === type.value && styles.segmentButtonTextActive
                      ]}>{type.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.helperText}>
                  {TOURNAMENT_CATEGORIES.find(t => t.value === (form.category || form.tournamentType))?.description}
                </Text>
              </View>

              {/* Match Status (Edit only) */}
              {isEditMode && (
                <View style={styles.formGroup}>
                  <Text style={styles.label}>Match Status</Text>
                  <View style={styles.segmentedControl}>
                    {MATCH_STATUSES.map((status) => (
                      <TouchableOpacity
                        key={status.value}
                        style={[
                          styles.segmentButton,
                          form.status === status.value && styles.segmentButtonActive
                        ]}
                        onPress={() => handleInputChange('status', status.value)}
                      >
                        <Text style={[
                          styles.segmentButtonText,
                          form.status === status.value && styles.segmentButtonTextActive
                        ]}>{status.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={styles.switchRow}>
                    <MaterialCommunityIcons name="timer" size={20} color={COLORS.accent} />
                    <Text style={styles.switchLabel}>Override automatic status</Text>
                    <Switch
                      value={form.statusOverride}
                      onValueChange={(value) => setForm(prev => ({ ...prev, statusOverride: value }))}
                      trackColor={{ false: COLORS.darkGray, true: COLORS.accent }}
                      thumbColor={form.statusOverride ? COLORS.white : COLORS.gray}
                    />
                  </View>
                  <Text style={styles.switchDescription}>
                    When disabled, status will update automatically based on start/end time
                  </Text>
                </View>
              )}

              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.label}>Entry Fee per player (₹) *</Text>
                  <TextInput
                    style={styles.input}
                    value={form.entryFee}
                    onChangeText={(text) => setForm(prev => ({ ...prev, entryFee: text }))}
                    placeholder="20"
                    placeholderTextColor={COLORS.gray}
                    keyboardType="numeric"
                  />
                </View>
                {(form.category || form.tournamentType) === 'battle_royale' && (
                  <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                    <Text style={styles.label}>Per Kill Amount (₹) *</Text>
                    <TextInput
                      style={styles.input}
                      value={form.perKill}
                      onChangeText={(text) => setForm(prev => ({ ...prev, perKill: text }))}
                      placeholder="20"
                      placeholderTextColor={COLORS.gray}
                      keyboardType="numeric"
                    />
                  </View>
                )}
                <View style={[styles.formGroup, { flex: 1, marginLeft: (form.category || form.tournamentType) === 'battle_royale' ? 0 : 8 }]}>
                  <Text style={styles.label}>
                    {(form.category || form.tournamentType) === 'custom' ||
                    (form.category || form.tournamentType) === 'custom_match'
                      ? 'Winner Prize (₹) *'
                      : 'Total Prize Pool (₹) *'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={form.prizePool}
                    onChangeText={(text) => setForm(prev => ({ ...prev, prizePool: text }))}
                    placeholder={
                      (form.category || form.tournamentType) === 'custom' ||
                      (form.category || form.tournamentType) === 'custom_match'
                        ? 'Winner prize amount'
                        : 'Prize pool amount'
                    }
                    placeholderTextColor={COLORS.gray}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              {form.entryFee && form.maxParticipants && (
                <View style={styles.prizePoolSection}>
                  <View style={styles.prizePoolHeader}>
                    <MaterialCommunityIcons name="trophy" size={20} color={COLORS.accent} />
                    <Text style={styles.prizePoolTitle}>Prize Pool Estimate</Text>
                  </View>
                  <View style={styles.prizePoolDetails}>
                    <View style={styles.prizePoolItem}>
                      <Text style={styles.prizePoolLabel}>Total Collection:</Text>
                      <Text style={styles.prizePoolValue}>
                        ₹{((parseFloat(form.entryFee) || 0) * getMaxPlayerCount()).toLocaleString()}
                      </Text>
                      <Text style={styles.prizePoolHint}>
                        {`${getMaxPlayerCount()} players × ₹${form.entryFee || 0}/player`}
                        {form.mode !== 'solo'
                          ? ` (${getPayingUnits()} teams × ${form.teamSize || getTeamSizeFromMode(form.mode)})`
                          : ''}
                      </Text>
                    </View>
                    <View style={styles.prizePoolItem}>
                      <Text style={styles.prizePoolLabel}>Platform Fee (10%):</Text>
                      <Text style={styles.prizePoolValue}>
                        -₹{Math.floor(((parseFloat(form.entryFee) || 0) * getMaxPlayerCount()) * 0.1).toLocaleString()}
                      </Text>
                    </View>
                    <View style={[styles.prizePoolItem, styles.prizePoolTotal]}>
                      <Text style={styles.prizePoolTotalLabel}>Suggested Prize Pool:</Text>
                      <Text style={styles.prizePoolTotalValue}>
                        ₹{calculateTotalPrizePool().toLocaleString()}
                      </Text>
                    </View>
                    {(() => {
                      const isCustom =
                        (form.category || form.tournamentType) === 'custom' ||
                        (form.category || form.tournamentType) === 'custom_match';
                      const pool = calculateTotalPrizePool();
                      if (isCustom) {
                        return (
                          <View style={[styles.prizePoolItem, styles.prizePoolTotal]}>
                            <Text style={styles.prizePoolTotalLabel}>Winner Prize (100%):</Text>
                            <Text style={styles.prizePoolTotalValue}>
                              ₹{getCustomWinnerPrize(pool).toLocaleString()}
                            </Text>
                          </View>
                        );
                      }
                      const breakdown = calculateRecommendedRewards();
                      return (
                        <>
                          <View style={styles.prizePoolItem}>
                            <Text style={styles.prizePoolLabel}>1st Place (50%):</Text>
                            <Text style={styles.prizePoolValue}>₹{breakdown.first.toLocaleString()}</Text>
                          </View>
                          <View style={styles.prizePoolItem}>
                            <Text style={styles.prizePoolLabel}>2nd Place (30%):</Text>
                            <Text style={styles.prizePoolValue}>₹{breakdown.second.toLocaleString()}</Text>
                          </View>
                          <View style={styles.prizePoolItem}>
                            <Text style={styles.prizePoolLabel}>3rd Place (20%):</Text>
                            <Text style={styles.prizePoolValue}>₹{breakdown.third.toLocaleString()}</Text>
                          </View>
                        </>
                      );
                    })()}
                  </View>
                </View>
              )}

              {(form.category || form.tournamentType) === 'custom' && form.prizePool ? (
                <View style={styles.prizePoolSection}>
                  <View style={styles.prizePoolHeader}>
                    <MaterialCommunityIcons name="trophy-award" size={20} color={COLORS.accent} />
                    <Text style={styles.prizePoolTitle}>Prize Distribution</Text>
                  </View>
                  <View style={styles.prizePoolDetails}>
                    <View style={[styles.prizePoolItem, styles.prizePoolTotal]}>
                      <Text style={styles.prizePoolTotalLabel}>Winner Prize:</Text>
                      <Text style={styles.prizePoolTotalValue}>
                        ₹{getCustomWinnerPrize(parseFloat(form.prizePool) || calculateTotalPrizePool()).toLocaleString()}
                      </Text>
                    </View>
                    <Text style={styles.prizePoolHint}>
                      Clash Squad is 2 teams only. Winning team receives 100% of the prize. Losing team receives ₹0.
                    </Text>
                  </View>
                </View>
              ) : null}

              {(form.category || form.tournamentType) === 'battle_royale' && form.entryFee && form.perKill && (
                <View style={styles.prizePoolSection}>
                  <View style={styles.prizePoolHeader}>
                    <MaterialCommunityIcons name="target" size={20} color={COLORS.accent} />
                    <Text style={styles.prizePoolTitle}>Kill Reward System</Text>
                  </View>
                  <View style={styles.prizePoolDetails}>
                    <View style={styles.prizePoolItem}>
                      <Text style={styles.prizePoolLabel}>Per Kill Reward:</Text>
                      <Text style={styles.prizePoolValue}>₹{form.perKill}</Text>
                    </View>
                    <View style={styles.prizePoolItem}>
                      <Text style={styles.prizePoolLabel}>Max Potential (20 kills):</Text>
                      <Text style={styles.prizePoolValue}>
                        ₹{(parseFloat(form.perKill) * 20 || 0).toLocaleString()}
                      </Text>
                    </View>
                    <View style={styles.prizePoolItem}>
                      <Text style={styles.prizePoolLabel}>Entry Fee (per player):</Text>
                      <Text style={styles.prizePoolValue}>₹{form.entryFee}</Text>
                    </View>
                    <View style={[styles.prizePoolItem, styles.prizePoolTotal]}>
                      <Text style={styles.prizePoolTotalLabel}>Suggested Winner (1st):</Text>
                      <Text style={styles.prizePoolTotalValue}>
                        ₹{calculateRecommendedRewards().first.toLocaleString()}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.label}>Game Mode</Text>
                  <View style={styles.modeToggleRow}>
                    {((form.category || form.tournamentType) === 'custom'
                      ? CUSTOM_GAME_MODES
                      : GAME_MODES
                    ).map((modeOption) => (
                      <TouchableOpacity
                        key={modeOption.value}
                        style={[
                          styles.modeToggleButton,
                          form.mode === modeOption.value && styles.modeToggleActive,
                        ]}
                        onPress={() => setForm(prev => ({
                          ...prev,
                          mode: modeOption.value,
                          teamSize: modeOption.teamSize,
                        }))}
                      >
                        <Text
                          style={[
                            styles.modeToggleText,
                            form.mode === modeOption.value && styles.modeToggleTextActive,
                          ]}
                        >
                          {modeOption.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                  <Text style={styles.label}>Battle Map</Text>
                  <View style={styles.modeToggleRow}>
                    {availableMaps.slice(0, 4).map((mapOption) => (
                      <TouchableOpacity
                        key={mapOption.value}
                        style={[
                          styles.modeToggleButton,
                          form.map === mapOption.value && styles.modeToggleActive,
                        ]}
                        onPress={() => setForm((prev) => ({ ...prev, map: mapOption.value }))}
                      >
                        <Text
                          style={[
                            styles.modeToggleText,
                            form.map === mapOption.value && styles.modeToggleTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {mapOption.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {availableMaps.length > 4 ? (
                    <SimpleSelect
                      onValueChange={(value) => value && setForm((prev) => ({ ...prev, map: value }))}
                      items={availableMaps}
                      value={form.map}
                      placeholder={{ label: 'More maps...', value: null }}
                      style={{
                        inputIOS: styles.input,
                        inputAndroid: styles.input,
                        placeholder: { color: COLORS.gray },
                      }}
                    />
                  ) : null}
                </View>
              </View>

              {/* Team Configuration Display */}
              <View style={styles.teamConfigSection}>
                <View style={styles.teamConfigHeader}>
                  <MaterialCommunityIcons name="account-group" size={20} color={COLORS.accent} />
                  <Text style={styles.teamConfigTitle}>
                    {(form.category || form.tournamentType) === 'custom'
                      ? '1v1 / 2v2 / 4v4 — Team A vs Team B'
                      : 'Battle Royale Slots'}
                  </Text>
                </View>
                <View style={styles.teamConfigDetails}>
                  <View style={styles.teamConfigItem}>
                    <Text style={styles.teamConfigLabel}>Players per team:</Text>
                    <Text style={styles.teamConfigValue}>
                      {(form.category || form.tournamentType) === 'custom'
                        ? form.mode === 'squad'
                          ? 4
                          : form.mode === 'duo'
                            ? 2
                            : 1
                        : form.teamSize}
                    </Text>
                  </View>
                  <View style={styles.teamConfigItem}>
                    <Text style={styles.teamConfigLabel}>Max teams:</Text>
                    <Text style={styles.teamConfigValue}>
                      {(form.category || form.tournamentType) === 'custom'
                        ? 2
                        : form.maxParticipants
                          ? Math.floor(parseInt(form.maxParticipants) / form.teamSize)
                          : 0}
                    </Text>
                  </View>
                  <View style={styles.teamConfigItem}>
                    <Text style={styles.teamConfigLabel}>Total slots:</Text>
                    <Text style={styles.teamConfigValue}>
                      {(form.category || form.tournamentType) === 'custom'
                        ? (form.mode === 'squad' ? 8 : 2)
                        : form.maxParticipants || 0}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Start Date & Time *</Text>
                <View style={styles.dateTimeRow}>
                  <TouchableOpacity
                    style={[styles.input, styles.dateInput]}
                    onPress={() => setShowStartDatePicker(true)}
                  >
                    <MaterialCommunityIcons name="calendar" size={20} color={COLORS.accent} />
                    <Text style={styles.dateInputText}>{formatDateForDisplay(form.startDate)}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.input, styles.timeInput]}
                    onPress={() => setShowStartDatePicker(true)}
                  >
                    <MaterialCommunityIcons name="clock-outline" size={20} color={COLORS.accent} />
                    <Text style={styles.dateInputText}>{formatTimeForDisplay(form.startDate)}</Text>
                  </TouchableOpacity>
                </View>
                {showStartDatePicker && (
                  <WebSafeDateTimePicker
                    value={form.startDate || new Date()}
                    mode="datetime"
                    onChange={(event, selectedDate) => {
                      const cancelled = event?.type === 'dismissed' || !selectedDate;
                      if (cancelled) {
                        setShowStartDatePicker(false);
                        return;
                      }
                      setForm((prev) => ({ ...prev, startDate: selectedDate }));
                      if (Platform.OS !== 'ios') {
                        setShowStartDatePicker(false);
                      }
                    }}
                  />
                )}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Card Banner Title</Text>
                <TextInput
                  style={styles.input}
                  value={form.bannerTitle}
                  onChangeText={(text) => setForm((prev) => ({ ...prev, bannerTitle: text }))}
                  placeholder="e.g. SOLO FULL MAP TOURNAMENT"
                  placeholderTextColor={COLORS.gray}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Card Banner Image</Text>
                <TouchableOpacity
                  style={[styles.imagePickerButton, uploadingBanner && styles.disabledButton]}
                  onPress={pickBannerImage}
                  disabled={uploadingBanner}
                >
                  <MaterialCommunityIcons name="image" size={16} color={COLORS.white} />
                  <Text style={styles.imagePickerText}>
                    {uploadingBanner ? 'Uploading...' : form.bannerImage ? 'Change banner' : 'Upload banner'}
                  </Text>
                </TouchableOpacity>
                {form.bannerImage ? (
                  <Image source={{ uri: form.bannerImage }} style={styles.bannerPreview} resizeMode="cover" />
                ) : null}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Tournament Rules (one per line)</Text>
                <TextInput
                  style={[styles.input, styles.rulesTextArea]}
                  value={form.rulesText}
                  onChangeText={(text) => setForm((prev) => ({ ...prev, rulesText: text }))}
                  placeholder={'MINIMUM LEVEL 40+\nDOUBLE VECTOR AND M79 BAN\n...'}
                  placeholderTextColor={COLORS.gray}
                  multiline
                  numberOfLines={6}
                  textAlignVertical="top"
                />
              </View>

              {/* Room Credentials Section */}
              <View style={styles.sectionDivider}>
                <MaterialCommunityIcons name="key" size={20} color={COLORS.accent} />
                <Text style={styles.sectionDividerText}>Match ID & Password</Text>
              </View>

              <View style={styles.formRow}>
                <View style={[styles.formGroup, { flex: 1, marginRight: 8 }]}>
                  <Text style={styles.label}>Match ID</Text>
                  <TextInput
                    style={styles.input}
                    value={form.roomId}
                    onChangeText={(text) => setForm(prev => ({ ...prev, roomId: text }))}
                    placeholder="Enter Match ID"
                    placeholderTextColor={COLORS.gray}
                  />
                </View>
                <View style={[styles.formGroup, { flex: 1, marginLeft: 8 }]}>
                  <Text style={styles.label}>Password</Text>
                  <TextInput
                    style={styles.input}
                    value={form.roomPassword}
                    onChangeText={(text) => setForm(prev => ({ ...prev, roomPassword: text }))}
                    placeholder="Enter password"
                    placeholderTextColor={COLORS.gray}
                  />
                </View>
              </View>

              <View style={styles.formGroup}>
                <View style={styles.switchRow}>
                  <MaterialCommunityIcons name="eye" size={20} color={COLORS.accent} />
                  <Text style={styles.switchLabel}>Show to joined players only</Text>
                  <Switch
                    value={form.showRoomCredentials}
                    onValueChange={(value) => setForm(prev => ({ ...prev, showRoomCredentials: value }))}
                    trackColor={{ false: COLORS.darkGray, true: COLORS.accent }}
                    thumbColor={form.showRoomCredentials ? COLORS.white : COLORS.gray}
                  />
                </View>
                <Text style={styles.switchDescription}>
                  When enabled, players who joined this tournament will be able to see room credentials
                </Text>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity 
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={closeFormModal}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={[styles.modalButton, styles.createButton]}
                  onPress={handleSaveTournament}
                >
                  <Text style={styles.createButtonText}>{isEditMode ? 'Update' : 'Create'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Room Management Modal */}
      <Modal visible={showRoomModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Match ID & Password - {selectedTournamentForRoom?.name}
              </Text>
              <TouchableOpacity onPress={() => setShowRoomModal(false)}>
                <Ionicons name="close" size={24} color={COLORS.white} />
              </TouchableOpacity>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Match ID</Text>
              <TextInput
                style={styles.input}
                value={roomForm.roomId}
                onChangeText={(text) => setRoomForm(prev => ({ ...prev, roomId: text }))}
                placeholder="Enter Match ID"
                placeholderTextColor={COLORS.gray}
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>Password</Text>
              <TextInput
                style={styles.input}
                value={roomForm.roomPassword}
                onChangeText={(text) => setRoomForm(prev => ({ ...prev, roomPassword: text }))}
                placeholder="Enter password"
                placeholderTextColor={COLORS.gray}
              />
            </View>

            <Text style={styles.helperText}>
              Players who joined see Match ID & Password automatically 2 minutes before match start (or sooner if you force-show). Non-joined users never see them.
            </Text>

            <View style={styles.formGroup}>
              <View style={styles.switchRow}>
                <MaterialCommunityIcons 
                  name={roomForm.showRoomCredentials ? "eye" : "eye-off"} 
                  size={20} 
                  color={roomForm.showRoomCredentials ? COLORS.accent : COLORS.gray} 
                />
                <Text style={styles.switchLabel}>Force show now (override timer)</Text>
                <Switch
                  value={roomForm.showRoomCredentials}
                  onValueChange={(value) => setRoomForm(prev => ({ ...prev, showRoomCredentials: value }))}
                  trackColor={{ false: COLORS.darkGray, true: COLORS.accent }}
                  thumbColor={roomForm.showRoomCredentials ? COLORS.white : COLORS.gray}
                />
              </View>
              <Text style={styles.switchDescription}>
                When enabled, players who joined this tournament will be able to see room credentials
              </Text>
            </View>

            {/* Room Status Display */}
            <View style={styles.roomStatusSection}>
              <Text style={styles.roomStatusTitle}>Current Status:</Text>
              <View style={styles.roomStatusItem}>
                <Text style={styles.roomStatusLabel}>Match ID:</Text>
                <Text style={[styles.roomStatusValue, !roomForm.roomId && styles.roomStatusEmpty]}>
                  {roomForm.roomId || 'Not set'}
                </Text>
              </View>
              <View style={styles.roomStatusItem}>
                <Text style={styles.roomStatusLabel}>Room Password:</Text>
                <Text style={[styles.roomStatusValue, !roomForm.roomPassword && styles.roomStatusEmpty]}>
                  {roomForm.roomPassword || 'Not set'}
                </Text>
              </View>
              <View style={styles.roomStatusItem}>
                <Text style={styles.roomStatusLabel}>Visibility:</Text>
                <View style={[
                  styles.visibilityBadge,
                  { backgroundColor: roomForm.showRoomCredentials ? '#34C759' : COLORS.gray }
                ]}>
                  <MaterialCommunityIcons 
                    name={roomForm.showRoomCredentials ? "eye" : "eye-off"} 
                    size={12} 
                    color={COLORS.white} 
                  />
                  <Text style={styles.visibilityBadgeText}>
                    {roomForm.showRoomCredentials ? 'Visible' : 'Hidden'}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity 
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setShowRoomModal(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.modalButton, styles.createButton]}
                onPress={handleSaveRoomCredentials}
              >
                <Text style={styles.createButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Winners Declaration Modal */}
      <Modal visible={showWinnersModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Declare Winners</Text>
                <TouchableOpacity onPress={() => setShowWinnersModal(false)}>
                  <Ionicons name="close" size={24} color={COLORS.white} />
                </TouchableOpacity>
              </View>

              {selectedTournamentForWinners && (
                <View style={styles.selectionInfo}>
                  <Text style={styles.selectionTitle}>Tournament: {selectedTournamentForWinners.name}</Text>
                </View>
              )}

              {/* 1st Place */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>🥇 1st Place (Required) *</Text>
                <View style={styles.pickerContainer}>
                  <SimpleSelect
                    onValueChange={(itemValue) => setWinnersForm(prev => ({ ...prev, firstPlace: itemValue }))}
                    items={[
                      ...(Array.isArray(tournamentParticipants) && tournamentParticipants.length > 0
                        ? tournamentParticipants.map((participant) => ({
                            label: participant.username || participant.gamingUsername || participant.email || participant.user?.username || participant.user?.email || participant.playerName || 'Player',
                            value: participant._id,
                          }))
                        : []
                      ),
                    ]}
                    value={winnersForm.firstPlace}
                    placeholder={{ label: 'Select 1st Place Winner', value: null }}
                    style={{
                      inputIOS: styles.picker,
                      inputAndroid: styles.picker,
                      placeholder: { color: COLORS.gray },
                    }}
                    useNativeAndroidPickerStyle={false}
                    fixAndroidTouchableBug
                  />
                </View>
              </View>

              {/* 2nd Place */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>🥈 2nd Place (Optional)</Text>
                <View style={styles.pickerContainer}>
                  <SimpleSelect
                    onValueChange={(itemValue) => setWinnersForm(prev => ({ ...prev, secondPlace: itemValue }))}
                    items={[
                      ...(Array.isArray(tournamentParticipants) && tournamentParticipants.length > 0
                        ? tournamentParticipants.map((participant) => ({
                            label: participant.username || participant.gamingUsername || participant.email || participant.user?.username || participant.user?.email || participant.playerName || 'Player',
                            value: participant._id,
                          }))
                        : []
                      ),
                    ]}
                    value={winnersForm.secondPlace}
                    placeholder={{ label: 'Select 2nd Place Winner', value: null }}
                    style={{
                      inputIOS: styles.picker,
                      inputAndroid: styles.picker,
                      placeholder: { color: COLORS.gray },
                    }}
                    useNativeAndroidPickerStyle={false}
                    fixAndroidTouchableBug
                  />
                </View>
              </View>

              {/* 3rd Place */}
              <View style={styles.formGroup}>
                <Text style={styles.label}>🥉 3rd Place (Optional)</Text>
                <View style={styles.pickerContainer}>
                  <SimpleSelect
                    onValueChange={(itemValue) => setWinnersForm(prev => ({ ...prev, thirdPlace: itemValue }))}
                    items={[
                      ...(Array.isArray(tournamentParticipants) && tournamentParticipants.length > 0
                        ? tournamentParticipants.map((participant) => ({
                            label: participant.username || participant.gamingUsername || participant.email || participant.user?.username || participant.user?.email || participant.playerName || 'Player',
                            value: participant._id,
                          }))
                        : []
                      ),
                    ]}
                    value={winnersForm.thirdPlace}
                    placeholder={{ label: 'Select 3rd Place Winner', value: null }}
                    style={{
                      inputIOS: styles.picker,
                      inputAndroid: styles.picker,
                      placeholder: { color: COLORS.gray },
                    }}
                    useNativeAndroidPickerStyle={false}
                    fixAndroidTouchableBug
                  />
                </View>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity 
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={() => setShowWinnersModal(false)}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={[styles.modalButton, styles.createButton]}
                  onPress={handleSaveWinners}
                >
                  <Text style={styles.createButtonText}>Declare Winners</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Results Entry Modal */}
      <Modal visible={showResultsModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Match Results</Text>
                <TouchableOpacity onPress={() => setShowResultsModal(false)}>
                  <Ionicons name="close" size={24} color={COLORS.white} />
                </TouchableOpacity>
              </View>

              {selectedTournamentForResults && (
                <View style={styles.selectionInfo}>
                  <Text style={styles.selectionTitle}>Tournament: {selectedTournamentForResults.name}</Text>
                </View>
              )}

              <View style={styles.formGroup}>
                <Text style={styles.label}>Result Screenshot</Text>
                <TouchableOpacity
                  style={[styles.imagePickerButton, uploadingResult && styles.disabledButton]}
                  onPress={pickResultScreenshot}
                  disabled={uploadingResult}
                >
                  <MaterialCommunityIcons name="image" size={16} color={COLORS.white} />
                  <Text style={styles.imagePickerText}>
                    {uploadingResult ? 'Uploading...' : (resultScreenshotUrl ? 'Replace Screenshot' : 'Upload Screenshot')}
                  </Text>
                </TouchableOpacity>
                {resultScreenshotUrl ? (
                  <Text style={styles.helperText}>Uploaded: {resultScreenshotUrl}</Text>
                ) : null}
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.label}>Players</Text>
                {resultEntries.map((entry, index) => (
                  <View key={`${entry.userId}-${index}`} style={styles.resultRow}>
                    <Text style={styles.resultName}>{entry.name}</Text>
                    <View style={styles.resultInputs}>
                      {(selectedTournamentForResults?.category || 'battle_royale') === 'battle_royale' && (
                      <TextInput
                        style={styles.resultInput}
                        value={entry.kills}
                        onChangeText={(text) => updateResultEntry(index, 'kills', text)}
                        placeholder="Kills"
                        placeholderTextColor={COLORS.gray}
                        keyboardType="numeric"
                      />
                      )}
                      <TextInput
                        style={styles.resultInput}
                        value={entry.rank}
                        onChangeText={(text) => updateResultEntry(index, 'rank', text)}
                        placeholder="Rank"
                        placeholderTextColor={COLORS.gray}
                        keyboardType="numeric"
                      />
                      <TextInput
                        style={styles.resultInput}
                        value={entry.teamId}
                        onChangeText={(text) => updateResultEntry(index, 'teamId', text)}
                        placeholder="Team"
                        placeholderTextColor={COLORS.gray}
                      />
                    </View>
                  </View>
                ))}
              </View>

              {resultsPreview.length > 0 && (
                <View style={styles.resultsPreview}>
                  <Text style={styles.sectionTitle}>Calculated Rewards</Text>
                  {resultsPreview.map((result) => (
                    <View key={result._id} style={styles.previewRow}>
                      <Text style={styles.previewName}>{getParticipantName(result.userId)}</Text>
                      <Text style={styles.previewValue}>Kills: {result.kills || 0}</Text>
                      <Text style={styles.previewValue}>Rank: {result.rank || '-'}</Text>
                      <Text style={styles.previewValue}>Total: ₹{result.totalReward || 0}</Text>
                    </View>
                  ))}
                </View>
              )}

              {resultsLeaderboard && (
                <View style={styles.resultsPreview}>
                  <Text style={styles.sectionTitle}>Leaderboards</Text>
                  <Text style={styles.helperText}>Survival: sorted by rank</Text>
                  <Text style={styles.helperText}>Kills: sorted by kills</Text>
                  <Text style={styles.helperText}>Earnings: sorted by total reward</Text>
                </View>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton]}
                  onPress={() => setShowResultsModal(false)}
                >
                  <Text style={styles.cancelButtonText}>Close</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalButton, styles.createButton]}
                  onPress={handleCalculateResults}
                >
                  <Text style={styles.createButtonText}>Calculate Reward</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.modalButton, styles.createButton, styles.fullWidthButton]}
                onPress={handlePublishResults}
              >
                <Text style={styles.createButtonText}>Publish Results</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalButton, styles.createButton, styles.fullWidthButton]}
                onPress={handleDistributeRewards}
              >
                <Text style={styles.createButtonText}>Distribute Rewards</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onHide={hideToast}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.darkGray,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.white,
    textAlign: 'center',
    marginHorizontal: 16,
  },
  addButton: {
    padding: 8,
  },
  section: {
    margin: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 12,
  },
  tournamentCount: {
    fontSize: 14,
    color: COLORS.gray,
  },
  gameList: {
    paddingVertical: 8,
  },
  gameCard: {
    backgroundColor: COLORS.lightGray,
    borderRadius: 8,
    padding: 12,
    marginRight: 12,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    minWidth: 100,
  },
  gameCardSelected: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  gameCardText: {
    fontSize: 12,
    color: COLORS.white,
    marginTop: 4,
    textAlign: 'center',
  },
  gameCardTextSelected: {
    color: COLORS.white,
    fontWeight: 'bold',
  },
  gameModeList: {
    paddingVertical: 8,
  },
  gameModeCard: {
    backgroundColor: COLORS.lightGray,
    borderRadius: 12,
    padding: 14,
    marginRight: 12,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    minWidth: 120,
    maxWidth: 140,
  },
  gameModeCardSelected: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  gameModeCardText: {
    fontSize: 13,
    color: COLORS.white,
    marginTop: 6,
    textAlign: 'center',
    fontWeight: '600',
  },
  gameModeCardTextSelected: {
    color: COLORS.white,
    fontWeight: 'bold',
  },
  loadingContainer: {
    alignItems: 'center',
    padding: 40,
  },
  loadingText: {
    color: COLORS.gray,
    marginTop: 12,
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 8,
    textAlign: 'center',
  },
  tournamentCard: {
    backgroundColor: COLORS.lightGray,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.darkGray,
  },
  tournamentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  tournamentInfo: {
    flex: 1,
    marginRight: 12,
  },
  tournamentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  tournamentName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.white,
    flexShrink: 1,
  },
  autoBadge: {
    marginLeft: 8,
    backgroundColor: 'rgba(255,107,0,0.2)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoBadgeText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '800',
  },
  lockIcon: {
    marginLeft: 6,
  },
  tournamentGame: {
    fontSize: 12,
    color: COLORS.gray,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  statusincoming: {
    backgroundColor: 'rgba(255, 193, 7, 0.2)',
  },
  statusupcoming: {
    backgroundColor: 'rgba(255, 193, 7, 0.2)',
  },
  statusdraft: {
    backgroundColor: 'rgba(108, 117, 125, 0.35)',
  },
  statuslocked: {
    backgroundColor: 'rgba(255, 133, 0, 0.2)',
  },
  statusongoing: {
    backgroundColor: 'rgba(40, 167, 69, 0.2)',
  },
  statuslive: {
    backgroundColor: 'rgba(40, 167, 69, 0.2)',
  },
  statuscompleted: {
    backgroundColor: 'rgba(108, 117, 125, 0.2)',
  },
  statusresult_published: {
    backgroundColor: 'rgba(13, 61, 46, 0.6)',
  },
  statuscancelled: {
    backgroundColor: 'rgba(220, 53, 69, 0.25)',
  },
  statusText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  tournamentDetails: {
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  detailText: {
    fontSize: 12,
    color: COLORS.white,
    marginLeft: 6,
    marginRight: 16,
  },
  tournamentActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.darkGray,
    gap: 10,
  },
  moreButton: {
    backgroundColor: COLORS.accent,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  moreText: {
    color: '#111',
    fontWeight: '800',
    fontSize: 12,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#12182B',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: 28,
  },
  sheetTitle: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
    marginBottom: 8,
  },
  sheetItem: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  sheetItemText: { color: COLORS.accent, fontWeight: '700', fontSize: 15 },
  sheetDanger: { borderBottomWidth: 0 },
  sheetDangerText: { color: '#FF6B6B', fontWeight: '700', fontSize: 15 },
  sheetCancel: { color: '#9AA4B8', fontWeight: '600', textAlign: 'center' },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: COLORS.darkGray,
  },
  deleteButton: {
    backgroundColor: 'rgba(255, 107, 107, 0.2)',
  },
  lockedButton: {
    backgroundColor: 'rgba(255, 133, 0, 0.2)',
  },
  actionText: {
    fontSize: 12,
    color: COLORS.white,
    marginLeft: 4,
  },
  deleteText: {
    color: '#FF6B6B',
  },
  lockedText: {
    color: '#FF8500',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalContainer: {
    backgroundColor: COLORS.lightGray,
    borderRadius: 12,
    padding: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  formGroup: {
    marginBottom: 16,
  },
  formRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
    marginBottom: 8,
  },
  input: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.gray,
  },
  disabledInput: {
    opacity: 0.7,
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  rulesTextArea: {
    minHeight: 120,
  },
  modeToggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.gray,
  },
  modeToggleButton: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  modeToggleActive: {
    backgroundColor: COLORS.accent,
  },
  modeToggleText: {
    color: COLORS.gray,
    fontSize: 12,
    fontWeight: '600',
  },
  modeToggleTextActive: {
    color: COLORS.white,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  removeRuleButton: {
    marginLeft: 8,
    padding: 4,
  },
  addRuleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  addRuleText: {
    fontSize: 14,
    color: COLORS.accent,
    marginLeft: 6,
  },
  sectionDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.darkGray,
  },
  sectionDividerText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: COLORS.white,
    marginLeft: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  switchLabel: {
    fontSize: 14,
    color: COLORS.white,
    marginLeft: 8,
    flex: 1,
  },
  switchDescription: {
    fontSize: 12,
    color: COLORS.gray,
    fontStyle: 'italic',
    marginLeft: 28,
  },
  roomStatusSection: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 16,
    marginVertical: 16,
  },
  roomStatusTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 12,
  },
  roomStatusItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  roomStatusLabel: {
    fontSize: 12,
    color: COLORS.gray,
    width: 80,
  },
  roomStatusValue: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: 'bold',
    flex: 1,
  },
  roomStatusEmpty: {
    color: COLORS.gray,
    fontStyle: 'italic',
  },
  visibilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  visibilityBadgeText: {
    fontSize: 10,
    color: COLORS.white,
    marginLeft: 4,
    fontWeight: 'bold',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginHorizontal: 6,
  },
  cancelButton: {
    backgroundColor: COLORS.darkGray,
  },
  createButton: {
    backgroundColor: COLORS.accent,
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.gray,
  },
  createButtonText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  selectionInfo: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
  },
  selectionTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.white,
    marginBottom: 8,
  },
  selectionDetails: {
    gap: 4,
  },
  selectionText: {
    fontSize: 12,
    color: COLORS.gray,
  },
  dateTimeRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  dateInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  timeInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  dateInputText: {
    color: COLORS.white,
    marginLeft: 10,
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  pickerContainer: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.gray,
  },
  picker: {
    color: COLORS.white,
    backgroundColor: COLORS.darkGray,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  pickerItem: {
    backgroundColor: COLORS.darkGray,
    color: COLORS.white,
  },
  imagePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    gap: 8,
  },
  imagePickerText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },
  bannerPreview: {
    width: '100%',
    height: 120,
    borderRadius: 10,
    marginTop: 10,
    backgroundColor: COLORS.lightGray,
  },
  disabledButton: {
    opacity: 0.6,
  },
  resultRow: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  resultName: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.white,
    marginBottom: 6,
  },
  resultInputs: {
    flexDirection: 'row',
    gap: 6,
  },
  resultInput: {
    flex: 1,
    backgroundColor: COLORS.lightGray,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    color: COLORS.white,
    fontSize: 12,
    borderWidth: 1,
    borderColor: COLORS.gray,
  },
  resultsPreview: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  previewRow: {
    marginTop: 8,
  },
  previewName: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.white,
  },
  previewValue: {
    fontSize: 11,
    color: COLORS.gray,
  },
  fullWidthButton: {
    marginTop: 8,
  },
  gameImageContainer: {
    width: 32,
    height: 32,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
  },
  gameImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  popularBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: `${COLORS.error}20`,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
    gap: 2,
  },
  popularText: {
    fontSize: 8,
    color: COLORS.error,
    fontWeight: 'bold',
  },
  modeImageContainer: {
    width: 50,
    height: 50,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
    backgroundColor: COLORS.darkGray,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modeImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  modeDescription: {
    fontSize: 11,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 14,
    paddingHorizontal: 4,
  },
  teamConfigSection: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
  },
  teamConfigHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  teamConfigTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.white,
    marginLeft: 8,
  },
  teamConfigDetails: {
    gap: 6,
  },
  teamConfigItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  teamConfigLabel: {
    fontSize: 12,
    color: COLORS.gray,
  },
  teamConfigValue: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: 'bold',
  },
  prizePoolSection: {
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#FFD700',
  },
  prizePoolHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  prizePoolTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.white,
    marginLeft: 8,
  },
  prizePoolDetails: {
    gap: 6,
  },
  prizePoolItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  prizePoolLabel: {
    fontSize: 12,
    color: COLORS.gray,
  },
  prizePoolValue: {
    fontSize: 12,
    color: COLORS.white,
  },
  prizePoolHint: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 2,
  },
  prizePoolTotal: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
    marginTop: 8,
  },
  prizePoolTotalLabel: {
    fontSize: 14,
    color: COLORS.white,
    fontWeight: 'bold',
  },
  prizePoolTotalValue: {
    fontSize: 14,
    color: '#FFD700',
    fontWeight: 'bold',
  },
  placementRewardsSection: {
    marginBottom: 16,
  },
  autoFillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    marginBottom: 12,
    gap: 6,
  },
  autoFillText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },
  rulesPresetSection: {
    marginBottom: 12,
  },
  presetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.darkGray,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    gap: 6,
  },
  presetButtonText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: `${COLORS.accent}15`,
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontSize: 11,
    color: COLORS.accent,
    fontStyle: 'italic',
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: COLORS.darkGray,
    borderRadius: 8,
    padding: 4,
    marginBottom: 8,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentButtonActive: {
    backgroundColor: COLORS.accent,
  },
  segmentButtonText: {
    fontSize: 12,
    color: COLORS.gray,
    fontWeight: '500',
  },
  segmentButtonTextActive: {
    color: COLORS.white,
    fontWeight: '600',
  },
  helperText: {
    fontSize: 11,
    color: COLORS.gray,
    fontStyle: 'italic',
    marginTop: 4,
  },
});

export default TournamentManagement;