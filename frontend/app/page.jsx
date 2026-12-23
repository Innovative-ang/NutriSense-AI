"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowRight, CalendarDays, Check,
  CheckCircle2, ChefHat, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Clock3, Copy,
  Download, Droplets, FileHeart, FileText, Flame, Heart, Home, LogOut,
  Menu, Moon, Plus, Printer, ScanBarcode, Search, Settings, ShieldCheck, Sparkles, Star, Sun, Target, Trash2, Upload,
  Utensils, UserRound, Weight, X,
} from 'lucide-react';
import DeficiencyAssessment, { LabFindingsSummary, latestLabResults, NutrientCoverage, screeningFor } from './DeficiencyAssessment';
import DeficiencyEstimates, { DeficiencyRiskSummary, dietTotals, useDeficiencyEstimates } from './DeficiencyEstimates';

import { buildMealPlan, buildNutritionAssessment, planningRestrictions } from './nutritionPlanning';
import { NutritionEvidence, PersonalizedPlanning } from './PersonalizedPlanning';
import ProgressTracker from './ProgressTracker';
import FoodRecipeStudio from './FoodRecipeStudio';
import BarcodeScannerModal from './BarcodeScannerModal';

const API = '';
const today = new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0, 10);
const foodPhotos = {
  oats:'photo-1702648982253-8b851013e81f', porridge:'photo-1702648982253-8b851013e81f', banana:'photo-1571771894821-ce9b6c11b08e',
  poha:'photo-1589302168068-964664d93dc0', paneer:'photo-1585937421612-70a008356fbe', spinach:'photo-1585937421612-70a008356fbe',
  tofu:'photo-1546069901-ba9599a7e63c', bhurji:'photo-1525351484163-7529414344d8', phulka:'photo-1585937421612-70a008356fbe',
  roti:'photo-1585937421612-70a008356fbe', paratha:'photo-1589302168068-964664d93dc0', khichdi:'photo-1547592180-85f173990554',
  pulao:'photo-1516684732162-798a0062be99', idli:'photo-1589301760014-d929f3979dbc', dosa:'photo-1589301760014-d929f3979dbc',
  upma:'photo-1589302168068-964664d93dc0', chilla:'photo-1589302168068-964664d93dc0', moong:'photo-1546069901-ba9599a7e63c',
  curry:'photo-1585937421612-70a008356fbe', dal:'photo-1547592180-85f173990554', rice:'photo-1516684732162-798a0062be99',
  salad:'photo-1546069901-ba9599a7e63c', chickpea:'photo-1719196339826-c66c13ad5b86', chicken:'photo-1532550907401-a500c9a57435', egg:'photo-1525351484163-7529414344d8',
  chana:'photo-1599909533730-f9d5f8e5e0b9', beans:'photo-1515543904379-3d75787c8fca', burger:'photo-1565299507177-b0ac66763828',
  pizza:'photo-1565299624946-b28f40a0ae38', bread:'photo-1509440159596-0249088772ff', fish:'photo-1519708227418-c8fd9a32b7a2',
  soup:'photo-1547592180-85f173990554', general:'photo-1490645935967-10de6ba17061'
};
function foodImage(food,width=240){
  const external=food?.image_url||food?.image_front_url||food?.photo_url;
  if(external)return external;
  const text=String(food?.food_name||food?.name||food||'').toLowerCase();
  const key=Object.keys(foodPhotos).find(word=>text.includes(word))||'general';
  return `https://images.unsplash.com/${foodPhotos[key]}?auto=format&fit=crop&w=${width}&q=82`;
}
function FoodPhoto({food,className='',alt,loading='lazy'}){
  const label=alt||food?.food_name||food?.name||String(food||'Food');
  return <img className={className} src={foodImage(food)} alt={label} loading={loading} onError={e=>{if(e.currentTarget.dataset.fallback){e.currentTarget.style.visibility='hidden';return}e.currentTarget.dataset.fallback='true';e.currentTarget.src=`https://images.unsplash.com/${foodPhotos.general}?auto=format&fit=crop&w=240&q=80`}}/>;
}
const recipePhotoTiles = {
  "besan chilla": [.25,.25],
  "soya chunk pulao": [.75,.25],
  "methi soya curry with roti": [.25,.75],
  "sprouted moong chaat": [.75,.75],
};
function PlanningPhoto({food,loading='lazy'}){
  const label=String(food?.name || food || '').toLowerCase();
  const direct=food?.image_url||food?.image_front_url||food?.photo_url;
  const tile=recipePhotoTiles[label.trim()];
  if(!direct && tile) return <span className="nutrition-recipe-atlas" aria-hidden="true" style={{'--atlas-x':tile[0],'--atlas-y':tile[1]}}>
    <img src="/nutrition/indian-meal-thumbnails.png" alt="" loading={loading} decoding="async"
      onError={event=>{event.currentTarget.hidden=true}}/>
  </span>;
  const srcSet=direct ? undefined : [320,640,960].map(width=>`${foodImage(food,width)} ${width}w`).join(', ');
  return <img src={foodImage(food,640)} srcSet={srcSet}
    sizes="(max-width: 590px) 50vw, (max-width: 1060px) 40vw, 320px"
    alt="" loading={loading} decoding="async" onError={event=>{event.currentTarget.hidden=true}}/>;
}
const nav = [
  ['Dashboard', Home, 'emerald'],
  ['Food Diary', Utensils, 'amber'],
  ['Nutrition Insights', Activity, 'indigo'],
  ['AI Diet Recommendations', Sparkles, 'violet'],
  ['Health Assessments', FileHeart, 'rose'],
  ['Meal Plans', CalendarDays, 'teal'],
  ['Food Recipe', ChefHat, 'orange'],
  ['Goals', Target, 'sky'],
  ['Reports', FileText, 'cyan'],
];
const blankProfile = { name:'', age:28, gender:'Prefer not to say', height:165, weight:62, activity:'Moderate', diet:'No preference', allergies:'', conditions:'', goal:'Balanced nutrition' };
const targets = {
  calories:2000, protein:75, carbs:250, fat:67, fiber:30, iron:18, vitamin_d:15,
  vitamin_c:90, vitamin_b12:2.4, folate:400, zinc:11, vitamin_a:900, vitamin_e:15,
  calcium:1000, magnesium:400,
};
const makeReportGroupId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
function BrandLogo({ size = 34 }) {
  return <img src="/nutrisense-logo.png" alt="NutriSense AI" className="brand-logo-img" width={size} height={size} />;
}

async function api(path, options={}) {
  let response;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {...(options.headers||{})};
  if (!isFormData && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  try {
    response = await fetch(`${API}${path}`, {
      credentials:'include', ...options, headers,
    });
  } catch { throw new Error('Could not connect to the backend. Start the FastAPI server and try again.'); }
  let data = {};
  try { data = await response.json(); } catch { /* empty response */ }
  if (!response.ok) { const detail=data?.detail; const fallback=response.status>=500?'Server is temporarily unavailable or restarting. Please try again in a moment.':`Request failed with HTTP ${response.status}.`; const message=typeof detail==='string'?detail:Array.isArray(detail)?detail.map(item=>item.msg||JSON.stringify(item)).join('; '):detail?.message||(detail?JSON.stringify(detail):fallback); const error=new Error(message); error.status=response.status; throw error; }
  return data;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(blankProfile);
  const [avatarPhoto, setAvatarPhoto] = useState('');
  const avatarFileInput = useRef(null);
  const [screen, setScreen] = useState('loading');
  const [authNotice, setAuthNotice] = useState('');
  const [resetTokenFromUrl, setResetTokenFromUrl] = useState('');
  const [page, setPage] = useState('Dashboard');
  const [reviewScreening, setReviewScreening] = useState(false);
  const [diaryDate, setDiaryDate] = useState(today);
  const [entries, setEntries] = useState([]);
  const [diaryRevision, setDiaryRevision] = useState(0);
  const [foods, setFoods] = useState([]);
  const [planningFoods, setPlanningFoods] = useState(null);
  const [planningError, setPlanningError] = useState(false);
  const [planningRetry, setPlanningRetry] = useState(0);
  const [assessments, setAssessments] = useState([]);
  const [labs, setLabs] = useState([]);
  const [goals, setGoals] = useState({calories:2000,water:2,protein:75,carbs:250,fiber:30,focus:'Balanced nutrition'});
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalFood, setModalFood] = useState(null);
  const [manualFoodMeal, setManualFoodMeal] = useState(null);
  const [profileEditing, setProfileEditing] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [legalDoc, setLegalDoc] = useState(null);
  const [theme, setTheme] = useState('light');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const skipScrollResetRef = useRef(false);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointer = (event) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (screen !== 'app') return;
    if (skipScrollResetRef.current) {
      skipScrollResetRef.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const mainArea = document.querySelector('.app-shell .main-area');
    if (mainArea) mainArea.scrollTop = 0;
  }, [page, screen]);

  useEffect(() => {
    if (!user?.email) { setAvatarPhoto(''); return; }
    const dbAvatar = user.avatar || '';
    if (dbAvatar) {
      setAvatarPhoto(dbAvatar);
      try { window.localStorage.setItem(`nutrisense-avatar:${user.email.toLowerCase()}`, dbAvatar); } catch {}
      return;
    }
    let cached = '';
    try { cached = window.localStorage.getItem(`nutrisense-avatar:${user.email.toLowerCase()}`) || ''; } catch {}
    if (cached && cached.startsWith('data:image/')) {
      setAvatarPhoto(cached);
      api('/api/profile/avatar', { method: 'POST', body: JSON.stringify({ avatar: cached }) })
        .then((res) => {
          const saved = res?.avatar || cached;
          setUser((current) => current ? { ...current, avatar: saved } : current);
        })
        .catch(() => {});
    } else {
      setAvatarPhoto('');
    }
  }, [user?.email, user?.avatar]);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem('nutrisense-theme');
    if (savedTheme === 'dark') setTheme('dark');
  }, []);
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    window.localStorage.setItem('nutrisense-theme', next);
  };

  const notify = (message) => { setToast(message); window.setTimeout(() => setToast(''), 3200); };
  const uploadAvatar = async (event) => {
    const file=event.target.files?.[0]; if(!file)return;
    if(!file.type.startsWith('image/')){notify('Choose an image file for your profile photo.');event.target.value='';return;}
    if(file.size>10*1024*1024){notify('Choose an image smaller than 10 MB.');event.target.value='';return;}
    try{
      const bitmap=await createImageBitmap(file);const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
      const photo=canvas.toDataURL('image/jpeg',.84);
      const saved = await api('/api/profile/avatar', { method: 'POST', body: JSON.stringify({ avatar: photo }) });
      const storedAvatar = saved?.avatar || photo;
      if (user?.email) {
        try { window.localStorage.setItem(`nutrisense-avatar:${user.email.toLowerCase()}`, storedAvatar); } catch {}
      }
      setAvatarPhoto(storedAvatar);
      setUser((current) => current ? { ...current, avatar: storedAvatar } : current);
      notify('Profile photo saved to your account.');
    }catch(error){notify(error?.message || 'This image could not be saved. Try another photo.');}
    event.target.value='';
  };
  const removeAvatar = async () => {
    try {
      await api('/api/profile/avatar', { method: 'DELETE' });
      if (user?.email) {
        try { window.localStorage.removeItem(`nutrisense-avatar:${user.email.toLowerCase()}`); } catch {}
      }
      setAvatarPhoto('');
      setUser((current) => current ? { ...current, avatar: '' } : current);
      notify('Profile photo removed.');
    } catch (error) {
      notify(error?.message || 'Could not remove profile photo.');
    }
  };
  const openFood = (food, meal, replaceEntryId) => {
    const mealTypes = ['Breakfast','Lunch','Snacks','Dinner'];
    const selectedMeal = mealTypes.includes(meal) ? meal : mealTypes.includes(food?.category) ? food.category : 'Lunch';
    setModalFood(food ? {...food, category:selectedMeal, _replace_entry_id:replaceEntryId||null} : null);
  };
  const openManualFood = (meal='Lunch', name='') => setManualFoodMeal({meal, name});
  const refreshData = useCallback(async () => {
    const [diary, foodList, assessmentList, labList, savedGoals, savedProfile] = await Promise.all([
      api(`/api/diary?date=${today}`), api('/api/foods'), api('/api/assessments'), api('/api/labs'), api('/api/goals'), api('/api/profile'),
    ]);
    setEntries(diary); setFoods(foodList); setAssessments(assessmentList); setLabs(labList);
    setGoals(savedGoals); if (savedProfile) setProfile(savedProfile);
  }, []);

  useEffect(() => {
    if (screen !== 'app') return;
    let active = true;
    api(`/api/diary?date=${diaryDate}`).then(rows => { if (active) setEntries(rows); }).catch(error => { if (active) notify(error.message || 'Could not load this day’s diary.'); });
    return () => { active = false; };
  }, [diaryDate, screen]);

  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const verifyToken = params?.get('verify_token') || '';
    const resetToken = params?.get('reset_token') || '';
    if (params && (verifyToken || resetToken)) {
      params.delete('verify_token');
      params.delete('reset_token');
      const clean = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (clean ? `?${clean}` : ''));
    }
    if (resetToken) setResetTokenFromUrl(resetToken);

    const run = async () => {
      if (verifyToken) {
        try {
          const verified = await api('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token: verifyToken }) });
          setAuthNotice(verified.message || 'Email address verified successfully.');
          notify(verified.message || 'Email address verified.');
        } catch (err) {
          setAuthNotice(err.message || 'Verification link is invalid or expired.');
        }
      }
      try {
        const info = await api('/api/auth/me');
        setUser(info);
        setAvatarPhoto(info.avatar || '');
        if (info.profile) setProfile(info.profile);
        if (resetToken) { setScreen('auth'); return; }
        if (info.profile_complete) { await refreshData(); setScreen('app'); }
        else setScreen('onboarding');
      } catch {
        setScreen('auth');
      }
    };
    run();
  }, [refreshData]);

  const signIn = async (email, password) => {
    setBusy(true);
    try {
      const info = await api('/api/auth/login', {method:'POST', body:JSON.stringify({email,password})});
      setUser(info);
      setAvatarPhoto(info.avatar || '');
      if (info.profile_complete) { await refreshData(); setScreen('app'); }
      else setScreen('onboarding');
    } finally { setBusy(false); }
  };
  const saveProfile = async (form, goDashboard=true) => {
    const saved = await api('/api/profile', {method:'POST', body:JSON.stringify({...form,age:Number(form.age),height:Number(form.height),weight:Number(form.weight)})});
    setProfile(saved); setDiaryDate(today); await refreshData(); setScreen('app'); if(goDashboard) setPage('Dashboard'); notify('Health profile saved.');
  };
  const logout = async () => { try { await api('/api/auth/logout',{method:'POST'}); } finally { setUser(null); setAvatarPhoto(''); setEntries([]); setDiaryDate(today); setScreen('auth'); setPage('Dashboard'); } };
  const deleteAccount = async (password) => {
    const emailKey = user?.email ? `nutrisense-avatar:${user.email.toLowerCase()}` : '';
    const res = await api('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ password }) });
    if (emailKey && typeof window !== 'undefined') window.localStorage.removeItem(emailKey);
    setUser(null);
    setProfile(blankProfile);
    setAvatarPhoto('');
    setEntries([]);
    setAssessments([]);
    setLabs([]);
    setDiaryDate(today);
    setAuthNotice(res.message || 'Your account and saved data were permanently deleted.');
    setPage('Dashboard');
    setScreen('auth');
    return res;
  };
  const addEntry = async (food, mealType='Lunch') => {
    const { _replace_entry_id, ...payload } = food;
    const entry = await api('/api/diary', {method:'POST',body:JSON.stringify({...payload,meal_type:mealType,entry_date:diaryDate})});
    if(_replace_entry_id){
      try{await api(`/api/diary/${_replace_entry_id}`,{method:'DELETE'})}catch(error){if(error.status!==404)throw error}
      setDiaryRevision(value=>value+1);
      setEntries(current=>[entry,...current.filter(item=>String(item.id)!==String(_replace_entry_id))]);
      setModalFood(null); notify(`${food.food_name || food.name} portion was updated.`); return;
    }
    setDiaryRevision(value=>value+1);
    setEntries(current => [entry,...current]); setModalFood(null); notify(`${food.food_name || food.name} was added to your food diary.`);
  };
  const deleteEntry = async (id) => {
    try {
      await api(`/api/diary/${id}`,{method:'DELETE'});
      setEntries(current=>current.filter(e=>e.id!==id));
      setDiaryRevision(value=>value+1);
      notify('Food entry deleted.');
    } catch(error) {
      if(error.status===404 || error.message==='Diary entry not found.') {
        setEntries(current=>current.filter(e=>e.id!==id));
        setDiaryRevision(value=>value+1);
        notify('That diary entry was already removed.');
        return;
      }
      notify(error.message || 'Could not remove this food entry. Please try again.');
    }
  };
  const deleteLab = async (id) => {
    try {
      await api(`/api/labs/${id}`,{method:'DELETE'});
      setLabs(current=>current.filter(item=>item.id!==id));
      notify('Lab result deleted.');
    } catch(error) {
      if(error.status===404) {
        setLabs(current=>current.filter(item=>item.id!==id));
        notify('That lab result was already removed.');
        return;
      }
      notify(error.message || 'Could not delete this lab result. Please try again.');
    }
  };
  const deleteLabReport = async (groupId) => {
    try {
      const result=await api(`/api/labs/report/${encodeURIComponent(groupId)}`,{method:'DELETE'});
      setLabs(current=>current.filter(item=>item.report_group!==groupId));
      notify(`${result.deleted_count} lab results from the report were deleted.`);
    } catch(error) {
      if(error.status===404) {
        setLabs(current=>current.filter(item=>item.report_group!==groupId));
        notify('That uploaded report was already removed.');
        return;
      }
      notify(error.message || 'Could not delete this report. Please try again.');
    }
  };
  const updateLab = async (id, value) => {
    const result=await api(`/api/labs/${id}`,{method:'PUT',body:JSON.stringify(value)});
    setLabs(current=>current.map(item=>item.id===id?result:item));
    notify('Lab result updated.');
    return result;
  };
  const totals = useMemo(() => entries.reduce((sum,e)=>{
    for(const key of Object.keys(targets)) sum[key]=(sum[key]||0)+Number(e[key]||0);
    return sum;
  },{}),[entries]);
  const deficiencyModel = useDeficiencyEstimates({
    profile, labs, request:api, date:diaryDate, account:screen==='app' ? user?.email : null, diaryRevision,
    intakeTargets:{
      calories:goals.calories||targets.calories, protein:goals.protein||targets.protein,
      fat:targets.fat, fiber:goals.fiber||targets.fiber,
    },
  });

  const planningAccount = screen==='app' ? user?.email : null;
  useEffect(() => {
    if (!planningAccount) return;
    const controller = new AbortController();
    setPlanningError(false);
    api('/api/foods/planning',{signal:controller.signal})
      .then(foods => { if (!controller.signal.aborted) setPlanningFoods({ account:planningAccount, items:foods }); })
      .catch(() => { if (!controller.signal.aborted) setPlanningError(true); });
    return () => controller.abort();
  },[planningAccount,planningRetry]);

  const planningTargets = {...targets,...deficiencyModel.intakeTargets};
  if (Number(profile.age) >= 19 && ['Male','Female'].includes(profile.gender)) {
    const isMale = profile.gender==='Male';
    planningTargets.vitamin_c = isMale ? 90 : 75;
    planningTargets.iron = !isMale && Number(profile.age) <= 50 ? 18 : 8;
    planningTargets.zinc = isMale ? 11 : 8;
    planningTargets.vitamin_a = isMale ? 900 : 700;
    planningTargets.magnesium = isMale ? (Number(profile.age)>=31?420:400) : (Number(profile.age)>=31?320:310);
    planningTargets.calcium = Number(profile.age)>70 || (!isMale && Number(profile.age)>50) ? 1200 : 1000;
  }
  const nutritionAssessment = buildNutritionAssessment({
    entries:entries.filter(entry=>entry.entry_date===diaryDate), labs, assessments,
    model:deficiencyModel, targets:planningTargets,
  });
  const planFoods = planningFoods?.account===planningAccount ? planningFoods.items : null;
  const plan = planFoods && ['Dashboard','AI Diet Recommendations','Meal Plans'].includes(page)
    ? buildMealPlan({foods:planFoods,profile,targets:planningTargets,assessment:nutritionAssessment,date:diaryDate}) : null;
  const openScreeningInputs = () => {
    skipScrollResetRef.current = true;
    setReviewScreening(true);
    setPage('Health Assessments');
  };
  const planningProps = {
    profile, assessment:nutritionAssessment, plan, loading:!planFoods&&!planningError,
    error:planningError&&!planFoods, retry:()=>setPlanningRetry(value=>value+1), openFood, targets:planningTargets,
  };

  if (screen==='loading') return <div className="loading-screen"><div className="logo-mark"><BrandLogo size={192}/></div><b>NutriSense AI</b><small className="loading-tagline">Smart Nutrition &amp; Wellness</small><span>Loading your nutrition space…</span><div className="loading-bar" aria-hidden="true"><span/></div></div>;
  if (screen==='auth') return <><AuthScreen onLogin={signIn} busy={busy} notify={notify} initialResetToken={resetTokenFromUrl} initialNotice={authNotice} onClearUrlReset={()=>setResetTokenFromUrl('')} onOpenLegal={setLegalDoc}/>{legalDoc&&<LegalModal kind={legalDoc} onClose={()=>setLegalDoc(null)}/>}</>;
  if (screen==='onboarding') return <Onboarding initial={profile} email={user?.email} onSave={saveProfile} onLogout={logout}/>;

  return <div className="app-shell" data-theme={theme}>
    <aside className={`sidebar ${mobileNav?'nav-open':''}`}>
      <div className="brand-lockup">
        <span className="brand-icon"><BrandLogo size={80}/></span>
        <span><b>NutriSense AI</b><small>Smart Diet &amp; Health</small></span>
        <button className="icon-button nav-close" onClick={()=>setMobileNav(false)} aria-label="Close menu"><X/></button>
      </div>
      <div className="nav-caption">YOUR SPACE</div>
      <nav>{nav.map(([label,Icon,tone])=><button key={label} className={`nav-item ${page===label?'selected':''}`} data-tone={tone} onClick={()=>{setPage(label);setMobileNav(false);}}><span className="nav-icon-badge" aria-hidden="true"><Icon size={16}/></span><span className="nav-label">{label}</span>{label==='AI Diet Recommendations'&&<span className="nav-ai">AI</span>}</button>)}</nav>
      {(() => {
        const calVal = Math.round(Number(totals.calories || 0));
        const calGoal = Math.round(Number(goals.calories || planningTargets.calories || 2000));
        const calPct = calGoal > 0 ? Math.min(100, Math.round((calVal / calGoal) * 100)) : 0;
        const protVal = Number(totals.protein || 0).toFixed(0);
        const protGoal = Math.round(Number(goals.protein || planningTargets.protein || 75));
        const flagged = (deficiencyModel?.cards || [])
          .filter((c) => c.estimate?.screen_positive_at_validation_threshold || c.estimate?.screen_positive)
          .sort((a, b) => (b.estimate?.risk_score ?? 0) - (a.estimate?.risk_score ?? 0))[0];
        const riskPct = flagged?.estimate?.risk_score != null ? ` · ${(flagged.estimate.risk_score * 100).toFixed(0)}%` : '';
        return (
          <div className="sidebar-pulse-card" aria-label="Daily nutrition pulse">
            <div className="sidebar-pulse-head">
              <span>TODAY&apos;S PULSE</span>
              <b>{entries.length} {entries.length === 1 ? 'meal' : 'meals'}</b>
            </div>
            <div className="sidebar-pulse-body">
              <div className="sidebar-pulse-ring" style={{ '--pulse-deg': `${Math.round(calPct * 3.6)}deg` }} aria-hidden="true">
                <span>{calPct}%</span>
              </div>
              <div className="sidebar-pulse-stats">
                <div><small>Energy</small><b>{calVal} / {calGoal}</b></div>
                <div><small>Protein</small><b>{protVal} / {protGoal} g</b></div>
              </div>
            </div>
            <button
              type="button"
              className={`sidebar-pulse-chip${flagged ? ' has-flag' : ''}`}
              onClick={() => { setPage(flagged ? 'Health Assessments' : 'Food Diary'); setMobileNav(false); }}
            >
              <span className="pulse-dot" aria-hidden="true" />
              <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {flagged ? `${flagged.title}${riskPct}` : '10 markers tracked'}
              </span>
              <ArrowRight size={12} />
            </button>
          </div>
        );
      })()}
      <div className="sidebar-bottom"><div className="nav-caption">ACCOUNT</div>
        <div className="sidebar-account-row">
          <button className={`nav-item ${page==='Profile'?'selected':''}`} data-tone="emerald" onClick={()=>{setProfileEditing(true);setPage('Profile');setMobileNav(false);}}><span className="nav-icon-badge" aria-hidden="true"><UserRound size={15}/></span><span className="nav-label">Profile</span></button>
          <button className={`nav-item ${page==='Settings'?'selected':''}`} data-tone="slate" onClick={()=>{setPage('Settings');setMobileNav(false);}}><span className="nav-icon-badge" aria-hidden="true"><Settings size={15}/></span><span className="nav-label">Settings</span></button>
        </div>
      </div>
    </aside>
    <main className="main-area">
      <header className="topbar">
        <button className="icon-button menu-trigger" onClick={()=>setMobileNav(true)} aria-label="Open menu"><Menu/></button>
        <div className="breadcrumbs"><span className="crumb-dot" aria-hidden="true"/><span>NutriSense AI</span><ChevronRight size={14}/><b>{page}</b></div>
        <div className="top-actions">
          {page!=='Food Diary' && <button type="button" className="topbar-quick-btn" onClick={()=>setPage('Food Diary')}><Plus size={14}/><span>Log meal</span></button>}
          <span className="today-label"><CalendarDays size={15}/>{new Date(`${diaryDate}T12:00:00`).toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span>
          <button className="icon-button theme-toggle" onClick={toggleTheme} title={`Switch to ${theme==='dark'?'light':'dark'} mode`} aria-label={`Switch to ${theme==='dark'?'light':'dark'} mode`}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>
          <div className="top-profile-wrap" ref={accountMenuRef}>
            <button
              type="button"
              className="top-profile"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((open) => !open)}
            >
              <div className="avatar small-avatar">{avatarPhoto ? <img src={avatarPhoto} alt=""/> : (profile.name || 'U').slice(0, 1).toUpperCase()}</div>
              <span>{profile.name || 'Profile'}</span>
              <ChevronDown size={14} className={accountMenuOpen ? 'is-rotated' : ''}/>
            </button>
            {accountMenuOpen && (
              <div className="top-profile-menu" role="menu" aria-label="Account menu">
                <div className="top-profile-header">
                  <div className="top-profile-avatar-wrap">
                    <div className="avatar">{avatarPhoto ? <img src={avatarPhoto} alt=""/> : (profile.name || user?.email || 'U').slice(0, 1).toUpperCase()}</div>
                    <span className="user-online-dot" aria-hidden="true"/>
                  </div>
                  <div className="user-meta">
                    <b>{profile.name || 'Your profile'}</b>
                    <small>{user?.email}</small>
                  </div>
                </div>
                <button type="button" role="menuitem" className="top-profile-item" onClick={() => { setProfileEditing(true); setPage('Profile'); setAccountMenuOpen(false); }}>
                  <UserRound size={15}/><span>Profile</span>
                </button>
                <button type="button" role="menuitem" className="top-profile-item" onClick={() => { setPage('Settings'); setAccountMenuOpen(false); }}>
                  <Settings size={15}/><span>Settings</span>
                </button>
                <div className="top-profile-divider" aria-hidden="true"/>
                <button type="button" role="menuitem" className="top-profile-item is-danger" onClick={() => { setAccountMenuOpen(false); logout(); }}>
                  <LogOut size={15}/><span>Log out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="page-wrap" data-feature={page.toLowerCase().replaceAll(" ","-")}>
        {page==='Dashboard'&&<><Dashboard profile={profile} diaryRevision={diaryRevision} planPreview={plan?.days[0]} deficiencyModel={deficiencyModel} entries={entries} labs={labs} goals={goals} planningTargets={planningTargets} date={diaryDate} today={today} avatarPhoto={avatarPhoto} onAvatarClick={()=>avatarFileInput.current?.click()} navigate={setPage} onReviewScreening={openScreeningInputs}/><ProgressTracker date={diaryDate} onDateChange={setDiaryDate}/><div className="medical-note"><ShieldCheck size={17}/><span>Nutrition values are estimates from logged foods. They don’t diagnose a deficiency or replace professional medical advice.</span></div></>}
        {page==='Food Diary'&&<FoodDiary key={user.email} accountEmail={user.email} profile={profile} planFoods={planFoods} entries={entries} foods={foods} goals={goals} planningTargets={planningTargets} date={diaryDate} today={today} onDateChange={setDiaryDate} openFood={openFood} openManual={openManualFood} remove={deleteEntry} onAdd={addEntry} notify={notify}/>}
        {page==='Nutrition Insights'&&<Insights date={diaryDate} goals={goals} entries={entries} navigate={setPage} planningTargets={planningTargets}/>}
        {page==='AI Diet Recommendations'&&<Recommendations {...planningProps} onPlan={()=>setPage("Meal Plans")}/>}
        {page==='Health Assessments'&&<Assessments reviewScreening={reviewScreening} onScreeningReviewed={setReviewScreening} nutritionAssessment={nutritionAssessment} deficiencyModel={deficiencyModel} onDiet={()=>setPage('AI Diet Recommendations')} profile={profile} assessments={assessments} labs={labs} notify={notify} onAssessment={async value=>{const result=await api('/api/assessments',{method:'POST',body:JSON.stringify(value)});setAssessments(current=>[result,...current]);notify('Health assessment saved.')}} onLab={async value=>{const result=await api('/api/labs',{method:'POST',body:JSON.stringify(value)});setLabs(current=>[result,...current]);}} onUpdateLab={updateLab} onDeleteAssessment={async id=>{await api(`/api/assessments/${id}`,{method:'DELETE'});setAssessments(current=>current.filter(item=>item.id!==id));notify('Symptom check-in deleted.');}} onDeleteLab={deleteLab} onDeleteLabReport={deleteLabReport}/>} 
        {page==='Meal Plans'&&<MealPlans {...planningProps}/>}
        {page==='Food Recipe'&&<FoodRecipeStudio profile={profile} assessment={nutritionAssessment} planFoods={planFoods} legacyLibrary={RECIPE_LIBRARY} addEntry={addEntry} api={api} FoodPhoto={FoodPhoto} onEditPreference={()=>{setProfileEditing(true);setPage('Profile');}}/>}
        {page==='Goals'&&<Goals goals={goals} planningTargets={planningTargets} onSave={async value=>{const saved=await api('/api/goals',{method:'POST',body:JSON.stringify(value)});setGoals(saved);notify('Goals updated.')}} totals={totals}/>}
        {page==='Reports'&&<Reports profile={profile} entries={entries} totals={totals} assessments={assessments} labs={labs} deficiencyModel={deficiencyModel} planningTargets={planningTargets} navigate={setPage}/>}
        {page==='Profile'&&<ProfilePage profile={profile} editing={profileEditing} setEditing={setProfileEditing} avatarPhoto={avatarPhoto} onAvatarClick={()=>avatarFileInput.current?.click()} onRemoveAvatar={removeAvatar} onSave={saveProfile}/>}
        {page==='Settings'&&<SettingsPage notify={notify} theme={theme} toggleTheme={toggleTheme} onDeleteAccount={deleteAccount}/>}
      </div>
      <footer className="app-footer"><span>NutriSense AI · Nutrition insights for everyday choices</span><span className="footer-legal-links"><button type="button" className="text-button" onClick={()=>setLegalDoc('privacy')}>Privacy Policy</button> · <button type="button" className="text-button" onClick={()=>setLegalDoc('terms')}>Terms of Use</button> · Estimates only</span></footer>
    </main>
    <input ref={avatarFileInput} className="avatar-file-input" type="file" accept="image/*" onChange={uploadAvatar} aria-label="Upload profile photo"/>
    {modalFood&&<FoodModal food={modalFood} onClose={()=>setModalFood(null)} onAdd={addEntry}/>}
    {manualFoodMeal&&<ManualFoodModal initialMeal={manualFoodMeal.meal} initialName={manualFoodMeal.name} onClose={()=>setManualFoodMeal(null)} onSave={async(value)=>{await addEntry(value,value.meal_type);setManualFoodMeal(null)}}/>}
    {legalDoc&&<LegalModal kind={legalDoc} onClose={()=>setLegalDoc(null)}/>}
    {toast&&<div className="toast"><CheckCircle2 size={18}/>{toast}</div>}
    {mobileNav&&<button className="nav-scrim" aria-label="Close navigation" onClick={()=>setMobileNav(false)}/>}
  </div>;
}

function AuthScreen({onLogin,busy,notify,initialResetToken='',initialNotice='',onClearUrlReset,onOpenLegal}) {
  const [mode,setMode]=useState(initialResetToken ? 'reset' : 'login');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [confirm,setConfirm]=useState('');
  const [resetCode,setResetCode]=useState('');
  const [resetToken,setResetToken]=useState(initialResetToken);
  const [submitting,setSubmitting]=useState(false);
  const [error,setError]=useState('');
  const [sent,setSent]=useState(initialNotice || (initialResetToken ? 'Enter a new password to complete your password reset.' : ''));

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
      setSent('Enter a new password to complete your password reset.');
      setError('');
    }
  }, [initialResetToken]);

  useEffect(() => {
    if (initialNotice) setSent(initialNotice);
  }, [initialNotice]);

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setSent('');
    if (next !== 'reset') {
      setResetToken('');
      setResetCode('');
      onClearUrlReset?.();
    }
  };

  const submit=async e=>{
    e.preventDefault();
    setError('');
    setSent('');
    setSubmitting(true);
    try{
      if(mode==='register'){
        if(password!==confirm) throw new Error('The passwords do not match.');
        const res = await api('/api/auth/register',{method:'POST',body:JSON.stringify({email,password})});
        setMode('login');
        setPassword('');
        setConfirm('');
        setSent(res.message || 'Your account was created successfully. Please sign in.');
      } else if (mode==='forgot') {
        const res = await api('/api/auth/forgot-password',{method:'POST',body:JSON.stringify({email})});
        setMode('reset');
        setResetToken('');
        setResetCode('');
        setPassword('');
        setConfirm('');
        setSent(res.message || 'Check your email for the 6-digit reset code.');
      } else if (mode==='reset') {
        if(password!==confirm) throw new Error('The passwords do not match.');
        const payload = resetToken
          ? { token: resetToken, new_password: password }
          : { email, code: resetCode, new_password: password };
        const res = await api('/api/auth/reset-password',{method:'POST',body:JSON.stringify(payload)});
        setMode('login');
        setResetToken('');
        setResetCode('');
        setPassword('');
        setConfirm('');
        onClearUrlReset?.();
        setSent(res.message || 'Password reset successfully. Please sign in.');
        notify?.('Password updated.');
      } else {
        await onLogin(email,password);
      }
    }catch(err){
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };
  const isBusy = busy || submitting;
  const headingEyebrow = mode==='login' ? 'WELCOME BACK' : mode==='register' ? 'TO YOUR NUTRITION SPACE' : mode==='forgot' ? 'PASSWORD RECOVERY' : 'SET NEW PASSWORD';
  const headingTitle = mode==='login' ? 'Sign in' : mode==='register' ? 'Create your account' : mode==='forgot' ? 'Forgot password' : 'Reset password';
  const headingSub = mode==='login'
    ? 'Use your email and password to continue.'
    : mode==='register'
      ? 'Start with an account, then complete your health profile.'
      : mode==='forgot'
        ? 'Enter your account email to receive a 6-digit reset code and link.'
        : (resetToken ? 'Choose a new password for your account.' : 'Enter the 6-digit code from your email and choose a new password.');
  const buttonLabel = mode==='login' ? 'Sign in' : mode==='register' ? 'Create account' : mode==='forgot' ? 'Send reset email' : 'Reset password';

  return <div className="auth-page"><div className="auth-story"><div className="auth-brand"><span className="brand-icon"><BrandLogo size={116}/></span><span><b className="auth-brand-title">NutriSense AI</b><small>Smart Nutrition &amp; Wellness</small></span></div><div className="auth-copy"><span className="eyebrow"><Sparkles size={15}/> YOUR PERSONAL NUTRITION SPACE</span><h1>Small choices.<br/><em>Better nourishment.</em></h1><p>Understand your food, build everyday habits, and keep your nutrition journey in one place.</p><div className="auth-feature"><div className="feature-icon"><Utensils size={19}/></div><span><b>Food diary</b><small>Log meals and follow your daily nutrients</small></span><CheckCircle2 size={18}/></div><div className="auth-feature"><div className="feature-icon warm"><Heart size={19}/></div><span><b>Personal health profile</b><small>Keep goals and preferences together</small></span><CheckCircle2 size={18}/></div><div className="auth-feature"><div className="feature-icon ml"><Sparkles size={19}/></div><span><b>ML &amp; lab insights</b><small>Screen 10 nutrients with blood test context</small></span><CheckCircle2 size={18}/></div></div><div className="auth-decoration" aria-hidden="true"><div className="decor-orb-ring"/><div className="decor-circle"><img className="decor-food-img" src={foodImage('Chickpea salad bowl',520)} alt="" loading="eager" decoding="async" onError={e=>{if(e.currentTarget.dataset.fallback)return;e.currentTarget.dataset.fallback='true';e.currentTarget.src=foodImage('general',520)}}/></div><div className="decor-pill one"><Sparkles size={13}/> 10-Nutrient AI</div><div className="decor-pill two"><Activity size={13}/> Daily Pulse</div><div className="decor-leaf one">✦</div><div className="decor-leaf two">✦</div></div><p className="auth-caption">A thoughtful way to see what’s on your plate.</p></div>
    <div className="auth-main"><div className="auth-card"><div className="mobile-auth-brand"><BrandLogo size={64}/><b>NutriSense AI</b></div><div className="auth-heading"><span className="eyebrow">{headingEyebrow}</span><h2>{headingTitle}</h2><p>{headingSub}</p></div>
      {sent&&<div className="success-banner"><CheckCircle2 size={17}/>{sent}</div>}{error&&<div className="error-banner"><CircleAlert size={17}/>{error}</div>}
      <form onSubmit={submit} className="auth-form">
        {!(mode==='reset' && resetToken) && <label>Email address<input type="email" placeholder="you@example.com" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/></label>}
        {mode==='reset' && !resetToken && <label>6-digit reset code<input type="text" inputMode="numeric" placeholder="123456" value={resetCode} onChange={e=>setResetCode(e.target.value)} minLength="6" maxLength="12" required/></label>}
        {mode!=='forgot' && <label>{mode==='reset' ? 'New password' : 'Password'}<input type="password" placeholder="At least 8 characters" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='login'?'current-password':'new-password'} minLength="8" required/></label>}
        {(mode==='register' || mode==='reset') && <label>Confirm {mode==='reset'?'new ':''}password<input type="password" placeholder="Enter password again" value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password" minLength="8" required/></label>}
        {mode==='login' && <button type="button" className="forgot-link" onClick={()=>switchMode('forgot')}>Forgot password?</button>}
        <button className="button primary-button full-button" disabled={isBusy}>{isBusy?<span className="spinner"/>:buttonLabel}<ArrowRight size={17}/></button>
      </form>
      <div className="auth-switch">
        {mode==='login' && <>New to NutriSense? <button type="button" onClick={()=>switchMode('register')}>Create an account</button></>}
        {mode==='register' && <>Already have an account? <button type="button" onClick={()=>switchMode('login')}>Sign in</button></>}
        {mode==='forgot' && <>Remembered your password? <button type="button" onClick={()=>switchMode('login')}>Back to sign in</button></>}
        {mode==='reset' && <>Need another code? <button type="button" onClick={()=>switchMode('forgot')}>Resend code</button> · <button type="button" onClick={()=>switchMode('login')}>Sign in</button></>}
      </div>
      <div className="auth-security"><ShieldCheck size={16}/> Your password is protected and never shown in your profile.</div>
    </div><div className="auth-legal">By continuing, you agree to our <button type="button" className="text-button" onClick={()=>onOpenLegal?.('terms')}>Terms of Use</button> &amp; <button type="button" className="text-button" onClick={()=>onOpenLegal?.('privacy')}>Privacy Policy</button>. Estimates are informational only, not a medical diagnosis.</div></div></div>;
}

function Onboarding({initial,email,onSave,onLogout}) {
  const [form,setForm]=useState({...blankProfile,...initial}); const [step,setStep]=useState(1); const [error,setError]=useState(''); const [saving,setSaving]=useState(false);
  const patch=(k,v)=>setForm(s=>({...s,[k]:v}));
  const submit=async e=>{e.preventDefault();setError('');if(step===1){setStep(2);return}setSaving(true);try{await onSave(form)}catch(err){setError(err.message)}finally{setSaving(false)}};
  return <div className="onboarding-page"><header className="onboarding-head"><div className="brand-lockup"><span className="brand-icon"><BrandLogo size={78}/></span><span><b>NutriSense AI</b><small>Smart Nutrition &amp; Wellness</small></span></div><button className="text-button" onClick={onLogout}><LogOut size={16}/> Sign out</button></header><div className="onboarding-body"><div className="onboarding-progress"><div className="progress-step done"><Check size={15}/></div><span className={step===2?'line-done':''}/><div className={`progress-step ${step===2?'done':''}`}>{step===2?<Check size={15}/>:2}</div><small>{step===1?'Step 1 of 2':'Step 2 of 2'}</small></div><div className="onboarding-card"><span className="eyebrow">LET’S PERSONALIZE YOUR SPACE</span><h1>{step===1?'Tell us about yourself':'Your nutrition preferences'}</h1><p>{step===1?`Set up your profile for ${email||'your account'}.`:'These details help organize your diary and goals.'}</p><form onSubmit={submit}><div className="form-grid">{step===1?<>
      <Field label="Your name"><input value={form.name} onChange={e=>patch('name',e.target.value)} placeholder="e.g. Ananya Sharma" required/></Field><Field label="Age"><input type="number" min="13" max="120" value={form.age} onChange={e=>patch('age',e.target.value)} required/></Field><Field label="Gender"><select value={form.gender} onChange={e=>patch('gender',e.target.value)}><option>Prefer not to say</option><option>Female</option><option>Male</option><option>Non-binary</option></select></Field><Field label="Height (cm)"><input type="number" min="51" max="249" value={form.height} onChange={e=>patch('height',e.target.value)} required/></Field><Field label="Weight (kg)"><input type="number" min="21" max="399" step="0.1" value={form.weight} onChange={e=>patch('weight',e.target.value)} required/></Field><Field label="Activity level"><select value={form.activity} onChange={e=>patch('activity',e.target.value)}><option>Sedentary</option><option>Light</option><option>Moderate</option><option>Active</option></select></Field>
      </>:<><Field label="Diet preference"><select value={form.diet} onChange={e=>patch('diet',e.target.value)}><option>No preference</option><option>Vegetarian</option><option>Vegan</option><option>Eggetarian</option><option>Non-vegetarian</option></select></Field><Field label="Your main goal"><select value={form.goal} onChange={e=>patch('goal',e.target.value)}><option>Balanced nutrition</option><option>Build healthier habits</option><option>Weight management</option><option>Improve energy</option><option>Support a nutrient goal</option></select></Field><Field label="Food allergies or restrictions" wide><textarea value={form.allergies} onChange={e=>patch('allergies',e.target.value)} placeholder="List any allergies or foods you avoid" rows="3"/></Field><Field label="Health conditions (optional)" wide><textarea value={form.conditions} onChange={e=>patch('conditions',e.target.value)} placeholder="Share only what you want to include in your profile" rows="3"/></Field></>}</div>{error&&<div className="error-banner"><CircleAlert size={17}/>{error}</div>}<div className="onboarding-actions">{step===2&&<button type="button" className="button secondary-button" onClick={()=>setStep(1)}><ChevronLeft size={17}/> Back</button>}<button className="button primary-button" disabled={saving}>{saving?'Saving…':step===1?'Continue':'Save profile and open dashboard'}<ArrowRight size={17}/></button></div></form></div><div className="onboarding-foot"><ShieldCheck size={16}/> Profile details are stored with your account and can be changed later.</div></div></div>;
}

function Field({label,children,wide=false}){return <label className={`field ${wide?'field-wide':''}`}><span>{label}</span>{children}</label>}
function PageTitle({eyebrow,title,subtitle,action}){return <div className="page-title-row"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>}
function Button({children,onClick,kind='primary',icon:Icon,disabled=false,type='button'}){return <button type={type} className={`button ${kind==='primary'?'primary-button':'secondary-button'}`} onClick={onClick} disabled={disabled}>{Icon&&<Icon size={17} />}{children}</button>}
function Pill({children,tone='green'}){return <span className={`pill pill-${tone}`}>{children}</span>}
function CardHeading({icon:Icon,title,sub,action}){return <div className="card-heading"><div className="heading-icon"><Icon size={17}/></div><div><h3>{title}</h3>{sub&&<p>{sub}</p>}</div>{action&&<div className="heading-action">{action}</div>}</div>}

const weeklyDayLabel = new Intl.DateTimeFormat('en-IN', { weekday:'short', timeZone:'UTC' });
const weeklyFullLabel = new Intl.DateTimeFormat('en-IN', { weekday:'long', month:'short', day:'numeric', timeZone:'UTC' });
const dayAtNoon = (date) => new Date(`${date}T12:00:00Z`);

function WeeklyIntake({ date, revision, goal }) {
  const [response,setResponse] = useState(null);
  const [selectedDate,setSelectedDate] = useState(date);
  useEffect(()=>{
    const controller = new AbortController();
    api(`/api/diary/weekly-intake?end_date=${encodeURIComponent(date)}`,{signal:controller.signal})
      .then(({days})=>{if(!controller.signal.aborted)setResponse({date,revision,days})})
      .catch(()=>{if(!controller.signal.aborted)setResponse({date,revision,error:true})});
    return ()=>controller.abort();
  },[date,revision]);

  const visible = response?.date===date && response.revision===revision ? response : null;
  const days = visible?.days || [];
  const selected = days.find(day=>day.date===selectedDate) || days.at(-1);
  const scale = Math.max(goal, ...days.map(day=>day.energy_kcal ?? 0)) * 1.09;
  const summarizeDay = (day) => {
    if (!day.entry_count) return 'No meals logged';
    if (day.energy_kcal == null) return 'Energy unavailable for logged meals';
    const partial = day.recorded_energy_entries < day.entry_count;
    return `${day.energy_kcal.toLocaleString('en-IN')} kcal${partial ? ' recorded · some meals missing energy' : ' recorded'}`;
  };
  const loggedDays = days.filter(day=>day.energy_kcal != null);
  const avgEnergy = loggedDays.length ? Math.round(loggedDays.reduce((sum,day)=>sum+day.energy_kcal,0)/loggedDays.length) : null;
  const peakDay = loggedDays.reduce((best,day)=>!best || day.energy_kcal > best.energy_kcal ? day : best, null);
  return <section className="panel trend-panel">
    <CardHeading icon={Activity} title="Weekly nutrition trend" sub="Energy recorded in Food Diary" action={<Pill tone="neutral">Last 7 days</Pill>}/>
    {!visible ? <p className="weekly-intake-state" role="status">Loading the last 7 diary days…</p>
      : visible.error ? <p className="weekly-intake-state" role="status">Weekly intake could not be loaded.</p>
      : <>
        <div className="weekly-intake-chart">
          <div className="weekly-intake-bars" aria-label="Daily energy intake" style={{'--weekly-goal-ratio':goal / scale}}>
            <span aria-hidden="true" className="weekly-intake-goal-line"/>
            {days.map(day=><button type="button" className="weekly-intake-day" key={day.date}
              aria-pressed={day.date===selected?.date}
              aria-label={`${weeklyFullLabel.format(dayAtNoon(day.date))}: ${summarizeDay(day)}`}
              title={summarizeDay(day)} onClick={()=>setSelectedDate(day.date)}>
              <span className="weekly-intake-column">
                <span className={`weekly-intake-fill${day.energy_kcal == null?' is-missing':''}`}
                  style={{height:day.energy_kcal == null ? '3px' : `max(3px, ${100 * day.energy_kcal / scale}%)`}}/>
              </span>
              <small>{weeklyDayLabel.format(dayAtNoon(day.date))}</small>
            </button>)}
          </div>
          <div className="weekly-intake-legend"><span><i/>Logged energy</span><span><i/>Goal · {goal.toLocaleString('en-IN')} kcal</span></div>
        </div>
        {selected && <p className="weekly-intake-selected" aria-live="polite">
          <b>{weeklyFullLabel.format(dayAtNoon(selected.date))}</b><span>{summarizeDay(selected)}</span>
        </p>}
        <div className="weekly-stats-strip">
          <div className="weekly-stat-pill"><small>Days logged</small><strong>{loggedDays.length} / 7</strong></div>
          <div className="weekly-stat-pill"><small>7-day avg</small><strong>{avgEnergy != null ? `${avgEnergy.toLocaleString('en-IN')} kcal` : '—'}</strong></div>
          <div className="weekly-stat-pill"><small>Peak day</small><strong>{peakDay ? `${weeklyDayLabel.format(dayAtNoon(peakDay.date))} · ${Math.round(peakDay.energy_kcal)} kcal` : '—'}</strong></div>
        </div>
      </>}
  </section>;
}

function Dashboard({profile,diaryRevision,planPreview,deficiencyModel,entries,labs,goals,planningTargets,date,today,avatarPhoto,onAvatarClick,navigate,onReviewScreening}){
  const [showAllNutrients,setShowAllNutrients]=useState(false);
  const [showAllBiomarkers,setShowAllBiomarkers]=useState(false);
  const totalGlasses = Math.max(4, Math.min(16, Math.round((Number(goals.water) || 2) * 4)));
  const hydrationKey = `nutrisense-water:${date}`;
  const [glasses,setGlasses]=useState(0);
  useEffect(()=>{
    try{ setGlasses(Math.max(0, Math.min(totalGlasses, Number(window.localStorage.getItem(hydrationKey)) || 0))); }
    catch{ setGlasses(0); }
  },[hydrationKey,totalGlasses]);
  const setWaterCount = (next) => {
    const clamped = Math.max(0, Math.min(totalGlasses, next));
    setGlasses(clamped);
    try{ window.localStorage.setItem(hydrationKey, String(clamped)); }catch{}
  };
  const greet=new Date().getHours()<12?'Good morning':new Date().getHours()<17?'Good afternoon':'Good evening';
  const daily=dietTotals(entries.filter(entry=>entry.entry_date===date));
  const t=planningTargets||targets;
  const cards=[
    {name:'Protein',value:daily.protein,target:goals.protein||t.protein,unit:'g',color:'#159b79',icon:<Activity size={17}/>},
    {name:'Iron',value:daily.iron,target:t.iron,unit:'mg',color:'#e99312',icon:'Fe'},
    {name:'Vitamin D',value:daily.vitamin_d,target:t.vitamin_d,unit:'μg',color:'#f04e70',icon:'☼'},
    {name:'Vitamin B12',value:daily.vitamin_b12,target:t.vitamin_b12,unit:'μg',color:'#0aa8b5',icon:'B12'},
  ];
  const microPills=[
    ['Folate',daily.folate,t.folate,'µg'],
    ['Calcium',daily.calcium,t.calcium,'mg'],
    ['Zinc',daily.zinc,t.zinc,'mg'],
    ['Vit C',daily.vitamin_c,t.vitamin_c,'mg'],
    ['Magnesium',daily.magnesium,t.magnesium,'mg'],
    ['Vit A',daily.vitamin_a,t.vitamin_a,'µg'],
  ];
  const allNutrients=[
    ['Calories',daily.calories,goals.calories||t.calories,'kcal'],
    ['Protein',daily.protein,goals.protein||t.protein,'g'],
    ['Carbohydrates',daily.carbs,goals.carbs||t.carbs,'g'],
    ['Fat',daily.fat,t.fat,'g'],['Fiber',daily.fiber,goals.fiber||t.fiber,'g'],
    ['Iron',daily.iron,t.iron,'mg'],['Vitamin D',daily.vitamin_d,t.vitamin_d,'µg'],
    ['Vitamin B12',daily.vitamin_b12,t.vitamin_b12,'µg'],
  ].filter(([,value])=>value!==undefined);
  if(daily.vitamin_c!==undefined)allNutrients.push(['Vitamin C',daily.vitamin_c,t.vitamin_c,'mg']);
  for(const [k,label,unit] of [['folate','Folate','µg DFE'],['zinc','Zinc','mg'],['vitamin_a','Vitamin A','µg RAE'],['vitamin_e','Vitamin E','mg'],['calcium','Calcium','mg'],['magnesium','Magnesium','mg']]){
    if(daily[k]!==undefined)allNutrients.push([label,daily[k],t[k],unit]);
  }
  const latestBiomarkers=latestLabResults(labs);
  const lowIntake=allNutrients.filter(([,value,target])=>target && value<target);
  const insightCopy=!allNutrients.length?'Log meals with nutrition values to see your intake summary.'
    :lowIntake.length?`Below target in your logged meals: ${lowIntake.map(([name])=>name).join(', ')}.`
    :'The tracked nutrients with goals are meeting their daily targets.';
  const progress=(value,target)=>Math.min(100,Math.max(0,target>0?Number(value)/Number(target)*100:0));
  const display=(value)=>Number(value).toFixed(Number(value)<10?1:0);
  return <><div className="welcome-row"><div><span className="eyebrow">YOUR NUTRITION OVERVIEW</span><h1>{greet}, {profile.name?.split(' ')[0]||'there'}! <span className="wave" aria-hidden="true">👋</span></h1><p>{date===today?'Here’s your nutrition overview and personalized recommendations.':`Here’s your nutrition overview for ${new Date(`${date}T12:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}.`}</p></div><Button kind="secondary" icon={Plus} onClick={()=>navigate('Food Diary')}>Add meal</Button></div><div className="dashboard-hero"><div className="health-summary"><div className="summary-top"><button type="button" className="avatar profile-avatar avatar-upload-button" onClick={onAvatarClick} title="Click to upload your profile photo" aria-label="Upload profile photo">{avatarPhoto?<span className="avatar-photo-crop"><img src={avatarPhoto} alt="Profile photo"/></span>:<span className="avatar-gender-default">{String(profile.gender||'').toLowerCase()==='female'?'👩':String(profile.gender||'').toLowerCase()==='male'?'👨':<UserRound size={23}/>}</span>}<span className="avatar-upload-badge"><Upload size={12}/></span></button><div><b>Your health summary</b><small>{profile.age} years <i/> {profile.gender} <i/> {profile.activity}</small></div><button className="link-button" onClick={()=>navigate('Profile')}>Edit profile <ArrowRight size={14}/></button></div><div className="summary-stats"><div><Weight size={17}/><b>{profile.weight} kg</b><small>Weight</small></div><div><span className="ruler-icon">↕</span><b>{profile.height} cm</b><small>Height</small></div><div><Activity size={17}/><b>{(Number(profile.weight)/(Number(profile.height)/100)**2).toFixed(1)}</b><small>BMI estimate</small></div><div><Target size={17}/><b>{profile.goal}</b><small>Your goal</small></div></div></div><div className="insight-hero"><div className="insight-kicker"><Sparkles size={16}/> YOUR AI NUTRITION INSIGHT</div><h3>{entries.length?'Your nutrition insight':'Start with your food diary'}</h3><p>{insightCopy}</p><button className="warm-button" onClick={()=>navigate(entries.length?'AI Diet Recommendations':'Food Diary')}>{entries.length?'View Recommendations':'Open food diary'} <ArrowRight size={15}/></button><div className="fruit-art" aria-hidden="true"><Utensils className="dashboard-food-glyph" size={36}/><PlanningPhoto food="Chickpea salad bowl" loading="eager"/></div></div></div>
    <div className="dashboard-grid dashboard-compact-grid">
      <section className="panel nutrient-panel"><CardHeading icon={Flame} title={date===today?'Today’s nutrient intake':'Nutrient intake'} sub={`${date===today?'Today’s':'Selected day’s'} logged foods · daily targets`} action={<button className="link-button" onClick={()=>setShowAllNutrients(true)}>View all <ArrowRight size={14}/></button>}/>{!allNutrients.length && <div className="quick-start-strip"><div><b style={{display:'block',fontSize:13}}>Ready to track today&apos;s intake</b><small className="muted">Log breakfast or lunch from the Indian food catalogue or USDA database to light up your nutrient rings.</small></div><Button icon={Plus} onClick={()=>navigate('Food Diary')}>Log first meal</Button></div>}<div className="nutrient-cards dashboard-nutrient-grid">{cards.map((item)=>{
          const hasVal = item.value !== undefined;
          const val = hasVal ? item.value : 0;
          const pct=progress(val,item.target);
          const key=({Protein:'protein',Iron:'iron','Vitamin D':'vitd','Vitamin B12':'b12'})[item.name];
          return <article className={`dashboard-intake-tile dashboard-intake-${key}`} key={item.name}
            style={{'--nutrient-color':item.color,'--ring-progress':`${pct*3.6}deg`}}>
            <div className="dashboard-intake-copy">
              <div><span className="dashboard-intake-icon">{item.icon}</span><h4>{item.name}</h4></div>
              <p><strong>{hasVal?display(val):'—'} {hasVal?item.unit:''}</strong> <small>/ {display(item.target)} {item.unit}</small></p>
              <small>{!hasVal ? 'Not logged yet' : val>=item.target?'Meets target':'Below target'}</small>
            </div>
            <div className="dashboard-intake-ring" role="meter" aria-label={`${item.name} toward target`} aria-valuemin={0}
              aria-valuemax={100} aria-valuenow={Math.round(pct)}><span>{hasVal?`${Math.round(pct)}%`:'—'}</span></div>
          </article>
        })}</div>
        <div className="dashboard-micro-pills" aria-label="Additional micronutrients recorded today">{microPills.map(([label,val,target,unit])=><span className="dashboard-micro-pill" key={label}><b>{label}</b> {val!==undefined ? `${display(val)}/${target} ${unit}` : `—/${target} ${unit}`}</span>)}</div>
        <div className="dashboard-macros-strip" aria-label="Today's macro totals">
          {[['Calories',daily.calories,goals.calories||t.calories,'kcal','macro-cal'],['Carbs',daily.carbs,goals.carbs||t.carbs,'g','macro-carb'],['Fat',daily.fat,t.fat,'g','macro-fat'],['Fiber',daily.fiber,goals.fiber||t.fiber,'g','macro-fiber']].map(([name,val,target,unit,cls])=>{
            const pct = val!==undefined ? progress(val,target) : 0;
            return <div className={`dashboard-macro-chip ${cls}`} key={name}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><small>{name}</small><small>{val!==undefined?`${Math.round(pct)}%`:'—'}</small></div>
              <strong>{val!==undefined ? `${display(val)} / ${display(target)} ${unit}` : `— / ${display(target)} ${unit}`}</strong>
              <div className="dashboard-macro-bar"><span style={{width:`${pct}%`}}/></div>
            </div>;
          })}
        </div>
      </section>
      <section className="panel risk-panel">
        <CardHeading icon={Heart} title="Deficiency Risk" sub="ML screening scores"/>
        <DeficiencyRiskSummary model={deficiencyModel}/>
        <LabFindingsSummary labs={labs}/>
        <div className="deficiency-actions">
          <button className="link-button" onClick={()=>setShowAllBiomarkers(true)}>Saved biomarkers <ArrowRight size={14}/></button>
          <button type="button" className="button primary-button" onClick={onReviewScreening}>Review screening inputs</button>
        </div>
      </section>
      <WeeklyIntake date={date} revision={diaryRevision} goal={goals.calories||targets.calories}/>
      <section className="panel plan-preview"><CardHeading icon={CalendarDays} title="7-day meal plan" sub="First day of your personalized plan" action={<button className="link-button" onClick={()=>navigate('Meal Plans')}>View plan <ArrowRight size={14}/></button>}/><div className="plan-meal-row">{(planPreview?.meals||[]).filter(({food})=>food).map(({slot:meal,food,servings})=><button className="plan-meal" key={meal} onClick={()=>navigate('Meal Plans')}><span className="meal-art" aria-hidden="true"><span className={`plan-meal-badge slot-${meal}`}>{meal}</span><Utensils className="dashboard-food-glyph" size={26}/><PlanningPhoto food={food.name}/></span><b>{food.name}</b><small>{Math.round((food.calories||0)*(servings||1))} kcal · {Math.round((food.protein||0)*(servings||1))} g protein</small></button>)}</div></section>
      <section className="panel dashboard-quick hydration-card">
        <div className="hydration-title-group"><div className="quick-icon water"><Droplets size={19}/></div><div><small>Daily water goal</small><b>{(glasses * 0.25).toFixed(2).replace(/\.00$/,'')} / {goals.water} L</b></div></div>
        <div className="quick-progress">
          <div className="hydration-glasses" role="group" aria-label="Hydration glasses (250 mL each)">{Array.from({length:totalGlasses},(_,i)=><button type="button" key={i} className={`hydration-glass-btn${i<glasses?' is-filled':''}`} onClick={()=>setWaterCount(i+1===glasses?i:i+1)} title={`${(i+1)*250} mL`} aria-label={`Log ${i+1} glass${i===0?'':'es'}`}>💧</button>)}</div>
          <div className="hydration-wave-track"><span className="hydration-wave-fill" style={{width:`${Math.round(glasses/totalGlasses*100)}%`}}/></div>
        </div>
        <button className="link-button" onClick={()=>navigate('Goals')}>Adjust in Goals <ArrowRight size={14}/></button>
      </section>
    </div>
    {showAllNutrients&&<div className="modal-backdrop nutrient-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setShowAllNutrients(false)}><section className="panel nutrient-overview-modal" role="dialog" aria-modal="true" aria-labelledby="all-nutrients-title"><div className="nutrient-modal-head"><div><span className="eyebrow">{date===today?'TODAY’S SUMMARY':'SELECTED DAY SUMMARY'}</span><h2 id="all-nutrients-title">All nutrient intake</h2><p>Food diary estimates compared with daily targets.</p></div><button className="icon-button" onClick={()=>setShowAllNutrients(false)} aria-label="Close nutrient summary"><X size={20}/></button></div><div className="all-nutrient-grid">{allNutrients.map(([name,value,target,unit])=>{const pct=progress(value,target);return <div className="all-nutrient-item" key={name}><div><b>{name}</b>{target&&<span>{Math.round(pct)}%</span>}</div><strong>{display(value)} <small>{unit}</small>{target&&<i>/ {display(target)} {unit}</i>}</strong>{target&&<div className="progress-track"><span style={{width:`${pct}%`}}/></div>}</div>})}</div><div className="medical-note"><ShieldCheck size={16}/> Food nutrient values are estimates and do not diagnose deficiencies.</div></section></div>}
    {showAllBiomarkers&&<div className="modal-backdrop nutrient-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setShowAllBiomarkers(false)}><section className="panel nutrient-overview-modal" role="dialog" aria-modal="true" aria-labelledby="all-biomarkers-title"><div className="nutrient-modal-head"><div><span className="eyebrow">LAB RESULTS</span><h2 id="all-biomarkers-title">Deficiency risk review</h2><p>Your saved lab values and report dates.</p></div><button className="icon-button" onClick={()=>setShowAllBiomarkers(false)} aria-label="Close biomarker review"><X size={20}/></button></div><div className="all-nutrient-grid">{latestBiomarkers.length ? latestBiomarkers.map(result=><div className="all-nutrient-item biomarker-modal-item" key={result.id}>
      <div><b>{result.marker}</b><span className="saved-marker">Saved</span></div>
      <strong>{result.value} {result.unit||''}</strong>
      <small>{result.result_date?`Report date: ${result.result_date}`:'Date unavailable'}</small>
    </div>) : <p>No blood-test measurements have been saved yet.</p>}</div><div className="modal-actions"><Button kind="secondary" onClick={()=>setShowAllBiomarkers(false)}>Close</Button><Button icon={Plus} onClick={()=>{setShowAllBiomarkers(false);navigate('Health Assessments')}}>Add lab results</Button></div></section></div>}
</>;
}

function FoodDiary({accountEmail,profile,planFoods,entries,foods,goals,planningTargets,date,today,onDateChange,openFood,openManual,remove,onAdd,notify}){
  const progress=(value,target)=>Math.min(100,Math.max(0,Number(target)>0?Number(value||0)/Number(target)*100:0));
  const [query,setQuery]=useState('');
  const [mealFilter,setMealFilter]=useState('All meals');
  const [quickMeal,setQuickMeal]=useState('Lunch');
  const [catalogOpen,setCatalogOpen]=useState(false);
  const [scannerOpen,setScannerOpen]=useState(false);
  const [recommendations,setRecommendations]=useState(null);
  const [recommendationError,setRecommendationError]=useState(false);
  const [search,setSearch]=useState(null);
  const [showAllDaily,setShowAllDaily]=useState(false);
  const restrictsDiet=['vegan','vegetarian','eggetarian'].includes(String(profile?.diet||'').toLowerCase());
  const [dietSafeOnly,setDietSafeOnly]=useState(restrictsDiet);
  const [copyingPrev,setCopyingPrev]=useState(false);
  const historyKey=`nutrisense-food-searches:${accountEmail.toLowerCase()}`;
  const favKey=`nutrisense-favs:${accountEmail.toLowerCase()}`;
  const [favorites,setFavorites]=useState(()=>{
    try{
      const saved=JSON.parse(window.localStorage.getItem(favKey)||'[]');
      return Array.isArray(saved) ? saved.filter(item=>item&&item.name).slice(0,24) : [];
    }catch{return []}
  });
  const toggleFavorite=(food)=>{
    const itemName=String(food?.food_name||food?.name||'').trim();
    if(!itemName)return;
    setFavorites(current=>{
      const exists=current.some(item=>item.name.toLowerCase()===itemName.toLowerCase());
      const next=exists
        ? current.filter(item=>item.name.toLowerCase()!==itemName.toLowerCase())
        : [{name:itemName,portion:food.portion||'1 serving',category:food.category||food.meal_type||'Lunch',calories:food.calories||0,protein:food.protein||0,carbs:food.carbs||0,fat:food.fat||0,fiber:food.fiber||0,iron:food.iron||0,vitamin_d:food.vitamin_d||0,vitamin_c:food.vitamin_c??null,vitamin_b12:food.vitamin_b12||0,folate:food.folate??null,zinc:food.zinc??null,vitamin_a:food.vitamin_a??null,vitamin_e:food.vitamin_e??null,calcium:food.calcium??null,magnesium:food.magnesium??null,nutrition_basis_g:food.nutrition_basis_g??null,recorded_nutrients:food.recorded_nutrients??null,source:food.source||'favorite'},...current].slice(0,24);
      try{window.localStorage.setItem(favKey,JSON.stringify(next))}catch{}
      notify?.(exists?`Removed ${itemName} from favorites.`:`Saved ${itemName} to ★ Favorites.`);
      return next;
    });
  };
  const isFavorite=(name)=>favorites.some(item=>item.name.toLowerCase()===String(name||'').trim().toLowerCase());
  const [recentSearches,setRecentSearches]=useState(()=>{
    try{
      const saved=JSON.parse(window.localStorage.getItem(historyKey)||'[]');
      return Array.isArray(saved) ? saved.filter(item=>typeof item==='string' && item.trim()).slice(0,10) : [];
    }catch{return []}
  });
  const term=query.trim();
  const groups=['Breakfast','Lunch','Snacks','Dinner'];
  const mealTabs=['All meals','Breakfast','Lunch','Dinner','Snacks','Recent Meals'];
  const nutrientTabs=['Iron','Protein','Vitamin C','Vitamin B12','Folate','Zinc','Vitamin A','Calcium'];
  const nutrientTabMap={
    Iron:['iron','mg',1], Protein:['protein','g',1], 'Vitamin C':['vitamin_c','mg',0],
    'Vitamin B12':['vitamin_b12','µg',1], Folate:['folate','µg',0], Zinc:['zinc','mg',1],
    'Vitamin A':['vitamin_a','µg',0], Calcium:['calcium','mg',0],
  };
  const showingHistory=!term && mealFilter==='Recent Meals';

  useEffect(()=>{
    try{window.localStorage.setItem(historyKey,JSON.stringify(recentSearches))}catch{}
  },[historyKey,recentSearches]);

  useEffect(()=>{
    if(!catalogOpen) return;
    const controller=new AbortController();
    setRecommendationError(false);
    api('/api/foods/recommendations',{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setRecommendations(result)})
      .catch(()=>{if(!controller.signal.aborted)setRecommendationError(true)});
    return()=>controller.abort();
  },[catalogOpen]);

  useEffect(()=>{
    if(!catalogOpen || !term) return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const results=await api(`/api/foods?q=${encodeURIComponent(term)}`,{signal:controller.signal});
        if(!controller.signal.aborted){
          setSearch({term,results,error:false});
          setRecentSearches(previous=>[term,...previous.filter(item=>item.toLowerCase()!==term.toLowerCase())].slice(0,10));
        }
      }catch{
        if(!controller.signal.aborted)setSearch({term,results:[],error:true});
      }
    },450);
    return()=>{clearTimeout(timer);controller.abort()};
  },[catalogOpen,term]);

  useEffect(()=>{
    if(!catalogOpen) return;
    const handler=event=>{if(event.key==='Escape')setCatalogOpen(false)};
    window.addEventListener('keydown',handler);
    return()=>window.removeEventListener('keydown',handler);
  },[catalogOpen]);

  const restrictions=useMemo(()=>planningRestrictions(profile||{}),[profile]);
  const planLookup=useMemo(()=>new Map((planFoods||[]).map(item=>[item.name.toLowerCase(),item])),[planFoods]);

  const searching=!!term && search?.term!==term;
  const fallbackMatches=foods.filter(food=>food.name.toLowerCase().includes(term.toLowerCase()));
  const rawVisible=term ? (search?.term===term ? (search.error ? fallbackMatches : search.results) : [])
    : recommendations?.[mealFilter] || [];
  const visibleFoods=useMemo(()=>{
    if(!dietSafeOnly || !restrictsDiet || term) return rawVisible;
    return rawVisible.filter(food=>{
      const tagged=planLookup.get(String(food.name||'').toLowerCase());
      return tagged ? restrictions.permits(tagged) : true;
    });
  },[rawVisible,dietSafeOnly,restrictsDiet,term,planLookup,restrictions]);

  function chooseTab(tab){
    setMealFilter(tab);
    setQuery('');
    setSearch(null);
    if(groups.includes(tab))setQuickMeal(tab);
  }
  function addCustom(){
    setCatalogOpen(false);
    openManual(quickMeal,term.slice(0,120));
  }
  async function copyYesterday(){
    if(copyingPrev || !onAdd) return;
    setCopyingPrev(true);
    try{
      const prev=new Date(`${date}T12:00:00`);
      prev.setDate(prev.getDate()-1);
      const prevStr=`${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}-${String(prev.getDate()).padStart(2,'0')}`;
      const rows=await api(`/api/diary?date=${prevStr}`);
      if(!rows?.length){ notify?.('No logged meals found for yesterday.'); return; }
      for(const row of rows){
        const {id,user_id,created_at,entry_date,...rest}=row;
        await onAdd({...rest,name:rest.food_name},rest.meal_type||'Lunch');
      }
      notify?.(`Copied ${rows.length} meal${rows.length===1?'':'s'} from ${prevStr}.`);
    }catch{
      notify?.('Could not copy previous day meals.');
    }finally{
      setCopyingPrev(false);
    }
  }

  const calorieGoal=Number(goals?.calories)||2000;
  const moveDate=(days)=>{const next=new Date(`${date}T12:00:00`);next.setDate(next.getDate()+days);onDateChange(`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`)};
  const dayEntries=entries.filter(entry=>entry.entry_date===date);
  const recorded=dietTotals(dayEntries);
  const t=planningTargets||targets;
  const summary=[
    ['Calories',recorded.calories,calorieGoal,'kcal','energy'],
    ['Protein',recorded.protein,Number(goals?.protein)||t.protein,'g','protein'],
    ['Iron',recorded.iron,t.iron,'mg','iron'],
    ['Vitamin D',recorded.vitamin_d,t.vitamin_d,'μg','vitd'],
    ['Vitamin B12',recorded.vitamin_b12,t.vitamin_b12,'μg','b12'],
  ];
  const extraDaily=[
    ['Carbs',recorded.carbs,goals?.carbs||t.carbs,'g'],
    ['Fat',recorded.fat,t.fat,'g'],
    ['Fiber',recorded.fiber,goals?.fiber||t.fiber,'g'],
    ['Vitamin C',recorded.vitamin_c,t.vitamin_c,'mg'],
    ['Folate',recorded.folate,t.folate,'µg'],
    ['Zinc',recorded.zinc,t.zinc,'mg'],
    ['Vitamin A',recorded.vitamin_a,t.vitamin_a,'µg'],
    ['Vitamin E',recorded.vitamin_e,t.vitamin_e,'mg'],
    ['Calcium',recorded.calcium,t.calcium,'mg'],
    ['Magnesium',recorded.magnesium,t.magnesium,'mg'],
  ];
  const selectFood=(food)=>{setCatalogOpen(false);openFood(food,quickMeal)};
  const activeNutrSpec= !term && nutrientTabMap[mealFilter];
  return <>
    <div className="diary-title-row"><div><span className="eyebrow">CHRONOLOGICAL INTAKE · FOOD DATABASE</span><h1>{date===today?'Today’s food diary':'Food diary'} <span>— {new Date(`${date}T12:00:00`).toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span></h1><p>Track meals, portions, and all 15 nutrients throughout your day.</p></div><div className="diary-date-nav"><button type="button" className="icon-button" onClick={()=>moveDate(-1)} aria-label="Previous day"><ChevronLeft size={19}/></button><label><CalendarDays size={16}/><input type="date" value={date} max={today} onChange={e=>e.target.value&&onDateChange(e.target.value)} aria-label="Choose diary date"/></label><button type="button" className="icon-button" onClick={()=>moveDate(1)} disabled={date>=today} aria-label="Next day"><ChevronRight size={19}/></button></div><div className="diary-title-actions"><button type="button" className="deficiency-edit-button" onClick={copyYesterday} disabled={copyingPrev} title="Copy all meals logged yesterday"><Copy size={14}/> {copyingPrev?'Copying…':'Copy yesterday'}</button><button className="diary-search-trigger" onClick={()=>setCatalogOpen(true)}><Search size={18}/> Search Food Database</button><button type="button" className="diary-barcode-trigger" onClick={()=>setScannerOpen(true)} title="Open camera to scan product barcode"><ScanBarcode size={18}/><span>Scan</span></button><Button icon={Plus} onClick={()=>openManual(quickMeal)}>Log a meal</Button></div></div>
    <section className="diary-daily-summary-wrap">
      <div className="diary-daily-summary"><div className="diary-summary-intro"><span className="diary-summary-icon"><Flame size={19}/></span><div><b>Daily summary</b><small>From {date===today?'today':new Date(`${date}T12:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short'})} · {dayEntries.length} {dayEntries.length===1?'food':'foods'}</small><button type="button" className="link-button" style={{padding:0,marginTop:4}} onClick={()=>setShowAllDaily(v=>!v)}>{showAllDaily?'Hide 10 extra nutrients':'All 15 nutrients →'}</button></div></div><div className="diary-summary-metrics">{summary.map(([label,value,target,unit,tone])=>{const hasVal=value!==undefined;const num=hasVal?Number(value):0;const pct=progress(num,target);return <div className={`diary-summary-metric ${tone}`} key={label}><div className="diary-summary-label"><span>{label}</span><b>{hasVal?`${Math.round(pct)}%`:'—'}</b></div><strong>{hasVal?num.toFixed(label==='Calories'?0:1):'—'} <small>/ {target} {unit}</small></strong><div className="diary-summary-track"><span style={{width:`${pct}%`}}/></div></div>})}</div></div>
      {showAllDaily && <div className="diary-extra-nutrients">{extraDaily.map(([label,val,target,unit])=>{const hasVal=val!==undefined;const num=hasVal?Number(val):0;const pct=progress(num,target);return <div className="diary-extra-pill" key={label}><div><small>{label}</small><span>{hasVal?`${Math.round(pct)}%`:'—'}</span></div><b>{hasVal?num.toFixed(1):'—'} / {target} {unit}</b><div className="progress-track"><span style={{width:`${pct}%`}}/></div></div>})}</div>}
    </section>
    {favorites.length>0 && <section className="diary-favorites-bar" aria-label="Favorite meals quick log">
      <span className="diary-fav-label"><Star size={14}/> Favorites</span>
      <div className="diary-fav-chips">{favorites.map(fav=><button type="button" key={fav.name} className="quick-log-chip" onClick={()=>openFood(fav,fav.category||quickMeal)} title={`Quick log ${fav.name} (${Math.round(fav.calories||0)} kcal)`}><Plus size={12}/> {fav.name}</button>)}</div>
    </section>}
    <section className="panel diary-table-card"><div className="diary-table-heading"><div className="heading-icon"><Utensils size={18}/></div><div><h2>{date===today?'Today’s logged meals':'Logged meals for this day'}</h2><p>{date===today?'Your logged foods for today':'Your saved foods for the selected date'} · Adjust portion, repeat, or remove anytime</p></div><button className="diary-table-add" onClick={()=>openManual(quickMeal)}><Plus size={16}/> Log a meal</button></div>
      <div className="diary-table-scroll"><div className="diary-table-head"><span>Meal &amp; time</span><span>Logged food &amp; portion</span><span>Energy</span><span>Protein</span><span>Carbs</span><span>Fiber</span><span>Iron (Fe)</span><span>Actions</span></div>
      {groups.map((group,gi)=>{const groupEntries=dayEntries.filter(e=>e.meal_type===group);const slotKcal=groupEntries.reduce((s,e)=>s+Number(e.calories||0),0);const slotProt=groupEntries.reduce((s,e)=>s+Number(e.protein||0),0);return <div className={`diary-meal-group group-tone-${gi}`} key={group}><div className="diary-group-label"><span className={`meal-dot dot-${gi}`}/><b>{group}</b><small>{groupEntries.length?`${groupEntries.length} ${groupEntries.length===1?'entry':'entries'} · ${Math.round(slotKcal)} kcal · ${slotProt.toFixed(1)} g protein`:'No entries yet'}</small><button className="diary-group-add" onClick={()=>{setQuickMeal(group);setCatalogOpen(true)}} aria-label={`Add food to ${group}`} title={`Add food to ${group}`}><Plus size={14}/></button></div>{groupEntries.map(e=><div className="diary-table-row" key={e.id}><div className="diary-table-meal"><span className={`meal-pill meal-pill-${gi}`}>{group}</span><small>{e.meal_time||'Logged'}</small></div><div className="diary-table-food"><FoodPhoto food={e} alt={e.food_name}/><div><b>{e.food_name}</b><small>{e.portion}</small></div></div><b className="macro-energy">{Number(e.calories).toFixed(0)} kcal</b><b className="macro-protein">{Number(e.protein).toFixed(1)} g</b><b className="macro-carbs">{Number(e.carbs||0).toFixed(1)} g</b><b className="macro-fiber">{Number(e.fiber||0).toFixed(1)} g</b><b className="macro-iron">{Number(e.iron||0).toFixed(1)} mg</b><div className="diary-table-actions"><button type="button" className={`fav-star-btn${isFavorite(e.food_name)?' is-fav':''}`} onClick={()=>toggleFavorite({...e,name:e.food_name,category:group})} aria-label={isFavorite(e.food_name)?`Remove ${e.food_name} from favorites`:`Save ${e.food_name} to favorites`} title="Favorite"><Star size={14}/></button><button className="portion-edit" onClick={()=>openFood({...e,name:e.food_name,category:group},group,e.id)}>Edit</button><button className="portion-edit" title="Log another serving" onClick={()=>{const {id,user_id,created_at,entry_date,...rest}=e;onAdd?.({...rest,name:e.food_name},group)}}>+1×</button><button className="portion-remove" onClick={()=>remove(e.id)}>Remove</button></div></div>)}</div>})}
      {!dayEntries.length&&<div className="diary-empty-state"><span><Utensils size={24}/></span><b>{date===today?'Your diary is ready for today':'No meals logged for this date'}</b><p>Search the food database, scan a product barcode with camera, copy yesterday’s meals, or pick a nutrient shortcut.</p><div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'center'}}><button className="diary-search-trigger" onClick={()=>setCatalogOpen(true)}><Search size={16}/> Search Food Database</button><button type="button" className="diary-barcode-trigger" onClick={()=>setScannerOpen(true)}><ScanBarcode size={16}/><span>Scan barcode</span></button><button type="button" className="button secondary-button" onClick={copyYesterday} disabled={copyingPrev}><Copy size={15}/> {copyingPrev?'Copying…':'Copy yesterday'}</button></div><div className="quick-log-chips">{['All meals','Iron','Vitamin C','Vitamin B12','Folate','Calcium'].map(tab=><button type="button" key={tab} className="quick-log-chip" onClick={()=>{chooseTab(tab);setCatalogOpen(true)}}>{tab}</button>)}</div></div>}
      </div></section>
    <div className="medical-note"><ShieldCheck size={17}/> Nutrient totals update for the selected diary date. Values are estimates and may vary with ingredients and portions.</div>
    {catalogOpen && <div className="catalog-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setCatalogOpen(false)}>
      <section className="food-search-panel catalog-dialog" role="dialog" aria-modal="true" aria-label="Food database">
        <div className="catalog-dialog-head">
          <CardHeading icon={Search} title="Food database" sub="Browse Indian dishes, search USDA, or tap scan to use camera."/>
          <span className="catalog-count">{showingHistory ? `${recentSearches.length} ${recentSearches.length===1?'search':'searches'}` : `${visibleFoods.length} items`}</span>
          <button type="button" className="catalog-custom-button" onClick={addCustom}><Plus size={14}/> Custom food</button>
          <button type="button" className="icon-button" onClick={()=>setCatalogOpen(false)} aria-label="Close food database"><X size={20}/></button>
        </div>
        <div className="quick-add-row">
          <span>◎ <b>Quick-adding to:</b> {quickMeal}</span>
          <div className="quick-add-controls">
            {restrictsDiet && (
              <button type="button" className={`quick-log-chip${dietSafeOnly?' is-diet-on':''}`} onClick={()=>setDietSafeOnly(v=>!v)}>
                {dietSafeOnly ? `✓ ${profile.diet} only` : 'All diets'}
              </button>
            )}
            <select aria-label="Quick-add meal slot" value={quickMeal} onChange={e=>setQuickMeal(e.target.value)}>{groups.map(g=><option key={g}>{g}</option>)}</select>
          </div>
        </div>
        <div className="catalog-search-input"><Search size={18}/>
          <input autoFocus aria-label="Search all foods" value={query} maxLength={100}
            onChange={e=>setQuery(e.target.value)} placeholder="Search any food, e.g. paneer, dosa, burger…"/>
          {query && <button type="button" onClick={()=>{setQuery('');setSearch(null)}}>Clear</button>}
          <button type="button" className="catalog-scan-btn" onClick={()=>{setCatalogOpen(false);setScannerOpen(true)}} title="Open camera barcode scanner" aria-label="Open camera barcode scanner">
            <ScanBarcode size={18}/>
          </button>
        </div>
        <div className="catalog-tabs-stack">
          <div className="filter-chips">
            {mealTabs.map(tab=><button type="button" className={!term&&mealFilter===tab?'chip-active':''}
              key={tab} aria-pressed={!term&&mealFilter===tab} onClick={()=>chooseTab(tab)}>{tab}</button>)}
          </div>
          <div className="filter-chips is-nutrients" aria-label="Filter by nutrient richness">
            {nutrientTabs.map(tab=><button type="button" className={!term&&mealFilter===tab?'chip-active':''}
              key={tab} aria-pressed={!term&&mealFilter===tab} onClick={()=>chooseTab(tab)}>{tab}</button>)}
          </div>
        </div>
        {searching && <p className="muted catalog-status" role="status">Searching all foods…</p>}
        {!term && !showingHistory && !recommendations && !recommendationError && <p className="muted catalog-status" role="status">Loading Indian suggestions…</p>}
        {!term && !showingHistory && !recommendations && recommendationError && <p className="inline-error" role="alert">Indian suggestions could not be loaded. Search or reopen the catalogue to try again.</p>}
        {term && search?.term===term && search.error && <p className="inline-error" role="alert">Online search is unavailable. You can still add a custom food.</p>}
        <div className="food-search-results catalog-results" aria-busy={searching}>
          {showingHistory && <section aria-label="Recent food searches">
            <p className="muted catalog-status">Recent searches</p>
            {recentSearches.length ? <div className="filter-chips">
              {recentSearches.map(item=><button type="button" key={item} onClick={()=>{setSearch(null);setQuery(item)}}><Clock3 size={12} aria-hidden="true"/> {item}</button>)}
            </div> : <p className="muted catalog-status">Your searches will appear here after you look up a food.</p>}
          </section>}
          {visibleFoods.map(food=>{
            const indian=food.source==='indian-curated';
            const source=indian?'Indian catalogue':food.source==='usda'?'USDA':food.source?.startsWith('openfoodfacts')?'Open Food Facts':'Local catalogue';
            const nutrHighlight=activeNutrSpec ? `${mealFilter} ${Number(food[activeNutrSpec[0]]||0).toFixed(activeNutrSpec[2])} ${activeNutrSpec[1]} · ` : '';
            return <div className="food-result catalog-food-result" key={`${food.source}-${food.source_id||food.name}`}>
              {indian ? <span className="food-thumb-photo" style={{display:'grid',placeItems:'center',color:'#176b59'}} aria-hidden="true"><Utensils size={19}/></span>
                : <FoodPhoto className="food-thumb-photo" food={food} alt=""/>}
              <div className="catalog-food-copy"><b>{food.name}</b><small>{food.portion} · {Math.round(food.calories||0)} kcal · {source}</small>
                <span><strong style={{color:'#0f766e'}}>{nutrHighlight}</strong>P {Number(food.protein||0).toFixed(1)}g · C {Number(food.carbs||0).toFixed(1)}g · Fib {Number(food.fiber||0).toFixed(1)}g</span>
              </div>
              <button type="button" className={`fav-star-btn${isFavorite(food.name)?' is-fav':''}`} onClick={()=>toggleFavorite(food)} aria-label={`Favorite ${food.name}`} title="Save to Favorites"><Star size={15}/></button>
              <button type="button" className="add-circle" onClick={()=>selectFood(food)} aria-label={`Add ${food.name}`}><Plus size={18}/></button>
            </div>;
          })}
          {term && !searching && !visibleFoods.length &&
            <div className="muted catalog-status"><p>No matching food found for “{term}”.</p>
              <button type="button" className="catalog-custom-button" onClick={addCustom}>Add as custom food</button></div>}
        </div>
        {!showingHistory && <div className="catalogue-note">
          {term ? 'Search includes foods across all meal categories.' : activeNutrSpec
            ? `Ranked highest to lowest ${mealFilter} per serving.`
            : 'Curated Indian picks. Tap the barcode icon above to scan packaged foods.'}
        </div>}
      </section>
    </div>}
    {scannerOpen && (
      <BarcodeScannerModal
        api={api}
        quickMeal={quickMeal}
        onClose={()=>setScannerOpen(false)}
        onAddProduct={openFood}
      />
    )}
  </>;
}
function Insights({date,goals,entries,navigate,planningTargets}){
  const recorded=dietTotals(entries.filter(entry=>entry.entry_date===date));
  const t = planningTargets || targets;
  const specs=[
    ['Carbohydrates','carbs',goals.carbs||t.carbs,'g','An important source of daily energy','C','#3b82f6'],
    ['Fiber','fiber',goals.fiber||t.fiber,'g','Found in legumes, fruit and whole grains','Fb','#10b981'],
    ['Iron','iron',t.iron,'mg','Supports oxygen transport and energy','Fe','#f59e0b'],
    ['Vitamin D','vitamin_d',t.vitamin_d,'μg','Supports bone and immune health','☼','#ec4899'],
    ['Vitamin B12','vitamin_b12',t.vitamin_b12,'μg','Essential for nerves and blood cells','B12','#8b5cf6'],
    ['Vitamin C','vitamin_c',t.vitamin_c,'mg','Found in citrus, guava and vegetables','C','#14b8a6'],
    ['Folate','folate',t.folate,'µg DFE','Found in lentils, beans and leafy greens','B9','#22c55e'],
    ['Zinc','zinc',t.zinc,'mg','Found in seeds, pulses and whole grains','Zn','#6366f1'],
    ['Vitamin A','vitamin_a',t.vitamin_a,'µg RAE','Found in carrots, greens and dairy','A','#f97316'],
    ['Vitamin E','vitamin_e',t.vitamin_e,'mg','Found in nuts, seeds and plant oils','E','#eab308'],
    ['Calcium','calcium',t.calcium,'mg','Found in dairy, ragi, sesame and tofu','Ca','#06b6d4'],
    ['Magnesium','magnesium',t.magnesium,'mg','Found in millets, dals, nuts and greens','Mg','#a855f7'],
  ];
  const values=specs.map(([name,key,target,unit,description,icon,accent])=>({
    name, key, value:recorded[key], hasValue:recorded[key]!==undefined, target, unit, description, icon, accent,
    pct: recorded[key]!==undefined && target>0 ? Math.min(100, Math.round(recorded[key]/target*100)) : 0,
  }));
  const recordedCount = values.filter(v=>v.hasValue).length;
  const miniOverview = values.filter(v=>['protein','iron','vitamin_d','vitamin_b12','folate','calcium','zinc','vitamin_c'].includes(v.key)).slice(0,6);
  return <>
    <PageTitle eyebrow="NUTRITION INSIGHTS" title="Understand your intake" subtitle="Visual breakdown of macronutrients and 10 key micronutrients against daily reference targets." action={<Button kind="secondary" icon={Plus} onClick={()=>navigate('Food Diary')}>Log food</Button>}/>
    <section className="insights-overview-banner">
      <div>
        <span className="pill" style={{background:'rgba(255,255,255,0.2)',color:'#fff'}}>{recordedCount} of {values.length} nutrients logged for {date}</span>
        <h2>{recordedCount ? 'Your daily micronutrient coverage' : 'No meals logged for this date yet'}</h2>
        <p>{recordedCount ? 'Compare your recorded Food Diary intake against personalized daily reference levels. Check Health Assessments for blood-test and ML screening context.' : 'All 12 tracked nutrients are ready below. Add a meal in Food Diary to watch your radial gauges and coverage bars fill in live.'}</p>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          <Button onClick={()=>navigate('Food Diary')}>Open Food Diary</Button>
          <Button kind="secondary" onClick={()=>navigate('AI Diet Recommendations')}>View AI Diet Ideas</Button>
        </div>
      </div>
      <div className="insights-mini-bars" aria-label="Nutrient target progress overview">
        {miniOverview.map(item=>(
          <div className="insights-mini-row" key={item.key}>
            <span>{item.name}</span>
            <div className="insights-mini-track"><span style={{width:`${item.pct}%`}}/></div>
            <b>{item.hasValue ? `${item.pct}%` : '—'}</b>
          </div>
        ))}
      </div>
    </section>
    <div className="insight-card-grid">
      {values.map(({name,value,hasValue,target,unit,description,icon,accent,pct})=>(
        <div className={`panel insight-card${hasValue?'':' is-unrecorded'}`} key={name} style={{'--card-accent':accent,'--pct':pct}}>
          <div className="insight-card-top">
            <span className="insight-nutrient-icon" style={{color:accent}}>{icon}</span>
            <div className="insight-card-ring" aria-hidden="true"><span>{hasValue?`${pct}%`:'—'}</span></div>
          </div>
          <h3>{name}</h3>
          <p>{description}</p>
          <div className="insight-amount"><b>{hasValue?Number(value).toFixed(1):'0.0'}</b><span> / {target} {unit}</span></div>
          <div className="progress-track"><span style={{width:`${pct}%`,background:accent}}/></div>
          <small>{hasValue ? (value>=target ? 'Meets daily target' : `${pct}% of daily reference`) : 'Not logged for this date'}</small>
        </div>
      ))}
    </div>
    <section className="panel insights-how"><CardHeading icon={Activity} title="How these estimates work" sub="Transparent by design"/><div className="how-grid"><div><span>01</span><b>Log foods and portions</b><p>Your diary entries are the source for the nutrient totals shown here.</p></div><div><span>02</span><b>Compare with a daily reference</b><p>Totals are compared against age/sex-adjusted daily reference targets.</p></div><div><span>03</span><b>Review with context</b><p>Symptoms and lab values need qualified interpretation. This screen does not diagnose deficiencies.</p></div></div></section>
    <div className="medical-note"><ShieldCheck size={17}/> This is an educational prototype; it is not medical advice or a clinical deficiency assessment.</div>
  </>;
}

function Recommendations(planning) {
  return <PersonalizedPlanning {...planning} Photo={PlanningPhoto}/>;
}

function Assessments({reviewScreening,onScreeningReviewed,nutritionAssessment,deficiencyModel,onDiet,profile,assessments,labs,notify,onAssessment,onLab,onUpdateLab,onDeleteAssessment,onDeleteLab,onDeleteLabReport}){
  const symptomFeatures={fatigue:'Fatigue or low energy',pale_skin:'Pale skin',hair_fall:'Hair fall',bone_pain:'Bone pain',muscle_weakness:'Muscle weakness',tingling_numbness:'Tingling or numbness',brittle_nails:'Brittle nails',mouth_ulcers:'Mouth ulcers',slow_wound_healing:'Slow wound healing',muscle_cramps:'Muscle cramps',bleeding_gums:'Bleeding gums',night_vision_issue:'Night vision changes',dry_skin:'Dry skin',brain_fog:'Brain fog'};
  const symptoms=Object.values(symptomFeatures);
  const labFields=[
    {marker:'Hemoglobin',label:'Hemoglobin',unit:'g/dL',range:'12–15.5 g/dL'},
    {marker:'MCV',label:'MCV (Mean corpuscular volume)',unit:'fL',range:'80–100 fL'},
    {marker:'MCH',label:'MCH (Mean corpuscular hemoglobin)',unit:'pg',range:'27–33 pg'},
    {marker:'RDW-CV',label:'RDW-CV (Red cell distribution width)',unit:'%',range:'11.5–14.5%'},
    {marker:'Iron',label:'Serum iron',unit:'μg/dL',range:'See lab report'},
    {marker:'Ferritin',label:'Ferritin',unit:'ng/mL',range:'See lab report',units:['ng/mL','μg/L']},
    {marker:'Vitamin D',label:'Vitamin D (25-OH)',unit:'ng/mL',range:'See lab report',units:['ng/mL','nmol/L']},
    {marker:'Vitamin B12',label:'Vitamin B12',unit:'pg/mL',range:'See report',units:['pg/mL','pmol/L','ng/L']},
    {marker:'Vitamin C',label:'Vitamin C',unit:'mg/dL',range:'See report',units:['mg/dL','mg/L','μmol/L']},
    {marker:'Folate',label:'Serum folate',unit:'ng/mL',range:'See lab report',units:['ng/mL','μg/L','nmol/L']},
    {marker:'RBC Folate',label:'RBC folate',unit:'ng/mL',range:'See lab report',units:['ng/mL','μg/L','nmol/L']},
    {marker:'Vitamin A',label:'Vitamin A (retinol)',unit:'μg/dL',range:'See lab report',units:['μg/dL','μg/L','μmol/L','mg/L','ng/mL']},
    {marker:'Zinc',label:'Zinc',unit:'μg/dL',range:'See lab report',units:['μg/dL','μg/L','μmol/L','mg/L']},
    {marker:'Calcium',label:'Serum calcium',unit:'mg/dL',range:'See lab report',units:['mg/dL','mmol/L']},
    {marker:'Magnesium',label:'Serum magnesium',unit:'mg/dL',range:'See lab report',units:['mg/dL','mmol/L']},
    {marker:'Vitamin E',label:'Vitamin E (alpha-tocopherol)',unit:'mg/L',range:'See lab report',units:['mg/L','mg/dL','μg/dL','μg/mL','μmol/L']},
    {marker:'Copper',label:'Serum or plasma copper',unit:'μg/dL',range:'See lab report',units:['μg/dL','μg/L','μmol/L','mg/L']},
    {marker:'Selenium',label:'Serum or plasma selenium',unit:'μg/L',range:'See lab report',units:['μg/L','μg/dL','μmol/L','ng/mL']},
    {marker:'hs-CRP',label:'hs-CRP (High-sensitivity CRP)',unit:'mg/L',range:'<3 mg/L'},
    {marker:'Serum cotinine',label:'Serum cotinine',unit:'ng/mL',range:'See lab report'},
    {marker:'Fasting glucose',label:'Fasting glucose',unit:'mg/dL',range:'70–99 mg/dL'},
  ];
  const [selected,setSelected]=useState([]);const [notes,setNotes]=useState('');const [manualValues,setManualValues]=useState({});const [reportFile,setReportFile]=useState(null);const [reportGroup,setReportGroup]=useState(null);const [detected,setDetected]=useState([]);const [extracting,setExtracting]=useState(false);const [extractError,setExtractError]=useState('');const [rawLabText,setRawLabText]=useState('');const [labError,setLabError]=useState('');const [symptomError,setSymptomError]=useState('');const [saving,setSaving]=useState(false);
  const toggle=s=>setSelected(current=>current.includes(s)?current.filter(item=>item!==s):[...current,s]);
  const [resultDate,setResultDate]=useState(today);
  const [manualMarker,setManualMarker]=useState(labFields[0].marker);
  const manualField = labFields.find(field => field.marker === manualMarker);
  const changeRow=(index,key,value)=>setDetected(rows=>rows.map((row,i)=>i===index?{...row,[key]:value}:row));
  const attachReport=async file=>{setResultDate(today);setReportFile(file);setReportGroup(file?makeReportGroupId():null);setDetected([]);setManualValues({});setExtractError('');setLabError('');if(!file)return;const data=new FormData();data.append('file',file);setExtracting(true);try{const result=await api('/api/labs/extract',{method:'POST',body:data});const tests=result.tests||[];setDetected(tests);if(tests.length){notify(result.ocr_used?`Extracted ${tests.length} lab markers using OCR.`:`Detected ${tests.length} lab markers.`);}}catch(error){setExtractError(error.message)}finally{setExtracting(false)}};
  const parsePastedLabText=async ()=>{if(!rawLabText.trim())return;setResultDate(today);setReportFile({name:'Pasted lab report text'});setReportGroup(makeReportGroupId());setDetected([]);setExtractError('');setLabError('');setExtracting(true);try{const result=await api('/api/labs/extract-text',{method:'POST',body:JSON.stringify({text:rawLabText})});setDetected(result.tests||[]);notify('Lab markers extracted from text.');}catch(error){setExtractError(error.message)}finally{setExtracting(false)}};
  const reportMetadata=()=>reportGroup?{report_group:reportGroup,report_name:reportFile?.name||'Uploaded blood test report'}:{};
  const saveManual = async (event) => {
    event.preventDefault();
    setLabError('');
    const form = new FormData(event.currentTarget);
    const field = manualField;
    const value = String(manualValues[manualMarker] ?? '').trim();
    if (!value) {
      setLabError('Enter a blood test result.');
      return;
    }
    setSaving(true);
    try {
      await onLab({
        marker: field.marker,
        value,
        unit: String(form.get('manualUnit') ?? field.unit),
        reference_range: String(form.get('manualReference') ?? '').trim(),
        result_date: String(form.get('manualDate')),
      });
      setManualValues({});
      notify('Lab result saved.');
    } catch (error) {
      setLabError(error.message || 'The lab result could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  const saveDetected=async event=>{
    event.preventDefault(); setLabError(''); setSaving(true);
    try {
      for(const row of detected){
        await onLab({...row,result_date:resultDate,...reportMetadata()});
        setDetected(remaining=>remaining.filter(item=>item!==row));
      }
      notify('Reviewed report saved.');
    } catch(error){setLabError(error.message)} finally{setSaving(false)}
  };
  const saveSymptoms=async()=>{setSymptomError('');if(!selected.length){setSymptomError('Select at least one symptom before saving.');return}try{await onAssessment({symptoms:selected,notes});setSelected([]);setNotes('')}catch(error){setSymptomError(error.message||'The symptom check-in could not be saved.')}};
  const checkins=assessments.slice(0,8);
  const savedLabs=labs.slice().sort((a,b)=>String(b.result_date||'').localeCompare(String(a.result_date||'')));
  const currentLabs = latestLabResults(savedLabs);
  const uploadedReports=Object.values(savedLabs.reduce((groups,item)=>{if(!item.report_group)return groups;const key=item.report_group;groups[key]??={id:key,name:item.report_name||'Uploaded blood test report',date:item.result_date,items:[]};groups[key].items.push(item);return groups;},{}));
  const individualLabs=savedLabs.filter(item=>!item.report_group);
  const flaggedCards=(deficiencyModel?.cards||[]).filter(c=>c.estimate?.screen_positive||Number(c.estimate?.risk_score)>=0.5);
  const outOfRangeCount=currentLabs.filter(lab=>screeningFor(lab).tone==='attention').length;
  const latestSymptoms=assessments[0]?.symptoms||[];
  const loadLatestSymptoms=()=>{if(!latestSymptoms.length)return;setSelected(latestSymptoms);setSymptomError('');};
  return <>
    <PageTitle eyebrow="HEALTH ASSESSMENTS" title="Your health overview" subtitle="Review nutrient findings, screening estimates and saved reports in one place." action={<Pill tone="neutral">Not a diagnosis</Pill>}/>
    <section className="assessment-hero-banner" aria-label="Health assessment status">
      <div className="assessment-hero-stats">
        <div className={`assessment-stat-tile ${flaggedCards.length>0?'is-alert':'is-ok'}`}>
          <span>Flagged nutrients</span>
          <strong>{flaggedCards.length}</strong>
          <small>{flaggedCards.length?flaggedCards.slice(0,3).map(c=>c.label).join(', '):'No elevated dietary or ML flags'}</small>
        </div>
        <div className={`assessment-stat-tile ${outOfRangeCount>0?'is-alert':''}`}>
          <span>Saved lab markers</span>
          <strong>{labs.length}</strong>
          <small>{outOfRangeCount>0?`${outOfRangeCount} out-of-range in latest panel`:currentLabs.length?`${currentLabs.length} in latest panel`:'Upload report or add manually'}</small>
        </div>
        <div className="assessment-stat-tile">
          <span>Active symptoms</span>
          <strong>{latestSymptoms.length}</strong>
          <small>{latestSymptoms.length?latestSymptoms.slice(0,2).join(', '):'None saved on latest check-in'}</small>
        </div>
      </div>
      <div className="assessment-hero-actions">
        {typeof deficiencyModel?.saveDietarySnapshots==='function'&&(
          <Button variant="secondary" icon={CheckCircle2} disabled={deficiencyModel.snapshotSaving} onClick={deficiencyModel.saveDietarySnapshots}>
            {deficiencyModel.snapshotSaving?'Saving snapshot…':deficiencyModel.snapshotSaved?'Risk snapshot saved':'Save risk snapshot'}
          </Button>
        )}
        <Button icon={Sparkles} onClick={onDiet}>View AI Diet Recommendations</Button>
      </div>
    </section>
    <nav className="assessment-navigation" aria-label="Health assessment sections">
      <a href="#nutrient-overview">Nutrient overview</a>
      <a href="#screening-estimates">Screening inputs</a>
      <a href="#add-health-information">Add health information</a>
      <a href="#assessment-history">History</a>
    </nav>
    <div id="nutrient-overview"><NutrientCoverage labs={labs} cards={deficiencyModel.cards}/></div>
    <div id="screening-estimates"><DeficiencyEstimates profile={profile} model={deficiencyModel} reviewInputs={reviewScreening} onInputsOpened={onScreeningReviewed}/></div>
    <div className="assessment-grid" id="add-health-information">
      <section className="panel assessment-form">
        <CardHeading icon={Heart} title="Symptom check-in" sub="Select any symptoms you want to record. These are not a diagnosis."/>
        {latestSymptoms.length>0&&(
          <div className="symptom-active-strip">
            <div className="symptom-active-head">
              <span>Latest saved check-in ({assessments[0]?.created_at?.slice(0,10)||'Recent'})</span>
              <button type="button" className="text-button" onClick={loadLatestSymptoms}>Load into form</button>
            </div>
            <div className="symptom-active-tags">
              {latestSymptoms.map(s=><span key={s} className="symptom-active-chip">{s}</span>)}
            </div>
          </div>
        )}
        <div className="symptom-grid">{symptoms.map(s=><button type="button" key={s} className={`symptom-option ${selected.includes(s)?'checked':''}`} onClick={()=>toggle(s)}><span className="checkbox-ui">{selected.includes(s)&&<Check size={13}/>}</span>{s}</button>)}</div>
        <label className="field"><span>Optional note</span><textarea rows="3" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Add a note for your own records"/></label>
        {symptomError&&<p className="inline-error">{symptomError}</p>}
        <Button icon={CheckCircle2} onClick={saveSymptoms}>Save symptom check-in</Button>

      </section>
      <section className="panel lab-form">
        <CardHeading icon={FileHeart} title="Add Blood Test Report" sub="Upload a report for auto-detection or enter the results below."/>
        <label className="lab-upload"><Upload size={18}/><span><b>{reportFile?reportFile.name:'Attach a blood test report or photo'}</b><small>PDF (digital or scanned), Lab Photo (JPG/PNG/WEBP), DOCX, TXT, or CSV · OCR supported</small></span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.docx,.txt,.csv,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv" onChange={e=>attachReport(e.target.files?.[0]||null)}/><span className="text-button">Browse</span></label>
        <details className="lab-paste-box"><summary>Or paste report text (WhatsApp / copy-pasted text)</summary><div className="lab-paste-inner"><textarea rows="3" value={rawLabText} onChange={e=>setRawLabText(e.target.value)} placeholder="Example:&#10;Vitamin D: 24 ng/mL (30 - 100)&#10;Hemoglobin: 12.6 g/dL (13 - 17)"/><Button kind="secondary" disabled={extracting||!rawLabText.trim()} onClick={parsePastedLabText}>{extracting?'Extracting…':'Extract lab values'}</Button></div></details>
        {extracting&&<p className="report-status">Reading report (running OCR if scanned/photo) and detecting lab values…</p>}{extractError&&<p className="inline-error">{extractError}</p>}
        {detected.length > 0 && <form onSubmit={saveDetected} className="report-review">
          <fieldset disabled={saving}>
            <legend>{detected.length} results to review</legend>
            <div className="report-review-row report-review-head" aria-hidden="true">
              <span>Test</span><span>Value</span><span>Unit</span><span>Reference range</span><span />
            </div>
            {detected.map((row, index) => (
              <div className="report-review-row" key={row.marker}>
                <strong>{row.marker}</strong>
                {[["value", "Value", 60], ["unit", "Unit", 30], ["reference_range", "Reference range", 255]].map(([key, label, maxLength]) => (
                  <label key={key}>
                    <span className="report-review-label">{label}</span>
                    <input aria-label={`${row.marker} ${label}`} required={key === "value"} maxLength={maxLength}
                      value={row[key] || ""} onChange={event => changeRow(index, key, event.target.value)} />
                  </label>
                ))}
                <button className="icon-button" type="button" aria-label={`Remove ${row.marker}`} title={`Remove ${row.marker}`}
                  onClick={() => setDetected(rows => rows.filter((_, position) => position !== index))}><Trash2 size={16}/></button>
              </div>
            ))}
            <div className="report-review-footer">
              <Field label="Test date"><input required type="date" max={today} value={resultDate} onChange={event => setResultDate(event.target.value)} /></Field>
              <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save reviewed report'}</Button>
            </div>
          </fieldset>
        </form>}
        <details><summary>Enter manually</summary><form onSubmit={saveManual}>
          <Field label="Test"><select value={manualMarker} onChange={e=>{setManualMarker(e.target.value);setManualValues({})}}>{labFields.map(f=><option key={f.marker} value={f.marker}>{f.label}</option>)}</select></Field>
          <Field label="Test date"><input required type="date" max={today} name="manualDate" defaultValue={today}/></Field>
          {manualField.units && <Field label={`${manualField.label} unit from report`}>
            <select key={manualMarker} name="manualUnit" defaultValue={manualField.units[0]}>
              {manualField.units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </Field>}
          <Field label="Reference range from report (optional)"><input name="manualReference" maxLength={255} placeholder="Enter both bounds if printed on the report"/></Field>
<div className="lab-field-grid">{labFields.filter(f=>f.marker===manualMarker).map(field=><Field key={field.marker} label={`${field.label} ${field.units?'':`(${field.unit})`}`}><input type="number" step="any" value={manualValues[field.marker]??''} onChange={e=>setManualValues(current=>({...current,[field.marker]:e.target.value}))} placeholder={`Reference: ${field.range}`}/></Field>)}</div><p className="lab-reference-note">Reference ranges are examples and can vary by laboratory, age, sex, and clinical context.</p><Button type="submit" icon={Plus} disabled={saving||extracting}>{saving?'Saving…':'Save blood test results'}</Button></form></details>{labError&&<p role="alert">{labError}</p>}
        <div className="privacy-inline"><ShieldCheck size={15}/> Uploaded reports are read in memory, not stored. Review auto-detected values before saving them.</div>
      </section>
    </div>
    <DeficiencyAssessment labs={currentLabs} assessments={assessments} onUpdateLab={onUpdateLab} onDeleteLab={onDeleteLab}/>
    <details className="assessment-secondary"><summary>View nutrition evidence</summary>
      <NutritionEvidence assessment={nutritionAssessment}/>
      <Button onClick={onDiet}>View diet suggestions</Button>
    </details>
    <details className="panel history-panel" id="assessment-history"><summary>Assessment history</summary><section>
      <CardHeading icon={Clock3} title="Recent check-ins and lab values" sub="Your saved health records"/>
      <div className="history-subsection"><div className="history-subheading"><div><h3>Symptom check-ins</h3><p>Recent saved check-ins</p></div><Pill tone="neutral">{checkins.length}</Pill></div>
        {checkins.length?<div className="checkin-history">{checkins.map(item=><div className="checkin-row" key={item.id}><div className="record-icon"><Heart size={16}/></div><div className="record-copy"><b>Symptom check-in</b><small>{item.symptoms?.length?item.symptoms.join(', '):'No symptoms selected'}</small></div><span className="record-date">{item.created_at?.slice(0,10)}</span><button type="button" className="icon-button record-delete" onClick={()=>onDeleteAssessment(item.id)} aria-label="Delete symptom check-in" title="Delete symptom check-in"><Trash2 size={16}/></button></div>)}</div>:<div className="history-empty">No symptom check-ins have been saved yet.</div>}
      </div>
      <div className="history-subsection lab-history"><div className="history-subheading"><div><h3>Saved lab results</h3><p>Structured results from manual entry and uploaded reports</p></div><Pill tone="neutral">{savedLabs.length} tests</Pill></div>
        {savedLabs.length?<div className="lab-record-groups">
          {uploadedReports.map(report=><section className="uploaded-lab-report" key={report.id}><div className="uploaded-lab-report-head"><div><span className="report-type-tag">Uploaded report</span><b>{report.name}</b><small>{report.items.length} values detected · {report.date||'Date unavailable'}</small></div><button type="button" className="report-delete-button" onClick={()=>onDeleteLabReport(report.id)}><Trash2 size={15}/>Delete entire report</button></div><div className="lab-tag-grid saved-lab-grid">{report.items.map((item,index)=><article className="lab-tag saved-lab-tag" key={item.id}><div className="saved-lab-tag-head"><span className="lab-tag-label">{item.marker}<small className="lab-index">{index+1}/{report.items.length}</small></span></div><strong className="lab-tag-value">{item.value}</strong><span className="lab-tag-unit">{item.unit||'Unit not recorded'}</span></article>)}</div></section>)}
          {individualLabs.length>0&&<section className="individual-lab-results"><div className="individual-lab-heading"><b>Individual lab values</b><small>Saved separately</small></div><div className="lab-tag-grid saved-lab-grid">{individualLabs.map(item=><article className="lab-tag saved-lab-tag" key={item.id}><div className="saved-lab-tag-head"><span className="lab-tag-label">{item.marker}</span><button type="button" className="icon-button record-delete" onClick={()=>onDeleteLab(item.id)} aria-label={`Delete ${item.marker}`} title={`Delete ${item.marker}`}><Trash2 size={16}/></button></div><strong className="lab-tag-value">{item.value}</strong><span className="lab-tag-unit">{item.unit||'Unit not recorded'}</span><small className="lab-tag-meta">Recorded {item.result_date||'—'}</small></article>)}</div></section>}
        </div>:<div className="history-empty">No lab results saved yet. Uploaded or manually entered values will appear here.</div>}
      </div>
    </section>
    </details><div className="medical-note"><ShieldCheck size={17}/> Symptoms and lab results can have many causes. Please review medical results with a qualified healthcare professional.</div>
  </>;
}

function MealPlans(planning) {
  return <PersonalizedPlanning {...planning} weekly Photo={PlanningPhoto}/>;
}

const RECIPE_LIBRARY = [
  {name:'Spinach and lentil bowl',emoji:'🥣',focus:'Iron · Folate · Fiber',tags:['iron','folate','fatigue','tired','low energy','weakness','spinach','lentil','dal'],diet:'vegan',meal:'Lunch',portion:'1 bowl',calories:365,protein:20,carbs:56,fat:7,fiber:14,iron:6.2,vitamin_d:0,vitamin_c:24,vitamin_b12:0,folate:185,zinc:2.3,vitamin_a:280,vitamin_e:1.8,calcium:115,magnesium:105,ingredients:['¾ cup cooked lentils','1 cup chopped spinach','½ cup cooked brown rice','½ tomato, chopped','1 tsp oil','Lemon, cumin and garlic'],steps:['Warm the oil in a pan and cook garlic and cumin for 30 seconds.','Add tomato and spinach; stir until the spinach softens.','Fold in cooked lentils and a splash of water. Simmer for 4–5 minutes.','Serve over brown rice and squeeze lemon on top.'],keywords:['lentil bowl','dal palak','spinach dal']},
  {name:'Chickpea and spinach curry',emoji:'🍛',focus:'Iron · Protein · Fiber',tags:['iron','protein','fiber','fatigue','tired','chickpea','spinach','curry','chana'],diet:'vegan',meal:'Dinner',portion:'1 bowl',calories:390,protein:19,carbs:61,fat:8,fiber:15,iron:6.8,vitamin_d:0,vitamin_c:26,vitamin_b12:0,folate:195,zinc:2.5,vitamin_a:265,vitamin_e:1.9,calcium:128,magnesium:112,ingredients:['¾ cup cooked chickpeas','1 cup spinach','½ cup tomato puree','¼ onion, chopped','½ tsp cumin and coriander','1 small whole-wheat roti'],steps:['Soften the onion in a pan with a little oil.','Add tomato puree and spices; cook until thickened.','Stir in chickpeas and a little water; simmer for 8 minutes.','Add spinach and cook until wilted. Serve with roti and lemon.'],keywords:['chana palak','chickpea curry','chole']},
  {name:'Masala dosa with sambar',emoji:'🥞',focus:'Energy · Plant protein · Fiber',tags:['dosa','masala dosa','potato','sambar','energy','breakfast'],diet:'vegan',meal:'Breakfast',portion:'1 dosa with sambar',calories:410,protein:13,carbs:67,fat:10,fiber:9,iron:3.1,vitamin_d:0,vitamin_c:16,vitamin_b12:0,folate:72,zinc:1.3,vitamin_a:55,vitamin_e:1.1,calcium:48,magnesium:64,ingredients:['2 dosa batter portions','1 small potato, boiled and mashed','¼ onion, sliced','½ cup sambar','½ tsp mustard seeds','Curry leaves and turmeric'],steps:['Heat a pan, add mustard seeds and curry leaves, then soften the onion.','Add mashed potato and turmeric; mix to make the filling.','Spread one portion of dosa batter thinly on a hot non-stick pan.','Cook until crisp, add potato filling, fold and serve with warm sambar.'],keywords:['dosa','masala dosa','south indian']},
  {name:'Paneer and quinoa bowl',emoji:'🥗',focus:'Protein · Calcium · Iron',tags:['protein','calcium','iron','paneer','quinoa','strength','muscle'],diet:'vegetarian',meal:'Lunch',portion:'1 bowl',calories:445,protein:27,carbs:48,fat:17,fiber:8,iron:4.1,vitamin_d:0.5,vitamin_c:48,vitamin_b12:1.1,folate:74,zinc:2.8,vitamin_a:155,vitamin_e:1.6,calcium:390,magnesium:98,ingredients:['100 g paneer cubes','¾ cup cooked quinoa','½ cup bell pepper','½ cup cucumber','1 tsp oil','Lemon, pepper and cumin'],steps:['Cook quinoa according to its package directions.','Season paneer with cumin and pepper; lightly pan-sear until golden.','Add bell pepper and cook for 2–3 minutes.','Serve over quinoa with cucumber and lemon.'],keywords:['paneer bowl','quinoa paneer']},
  {name:'Egg and spinach whole-grain toast',emoji:'🍳',focus:'Protein · Vitamin B12 · Iron',tags:['protein','vitamin b12','b12','iron','egg','eggs','fatigue','breakfast','strength'],diet:'eggetarian',meal:'Breakfast',portion:'2 eggs with toast',calories:355,protein:23,carbs:31,fat:15,fiber:6,iron:4.2,vitamin_d:2.1,vitamin_c:14,vitamin_b12:1.3,folate:88,zinc:2.1,vitamin_a:310,vitamin_e:2.1,calcium:108,magnesium:62,ingredients:['2 eggs','1 cup spinach','2 slices whole-grain bread','1 tsp oil','Black pepper and lemon'],steps:['Toast the whole-grain bread.','Wilt spinach in a pan with a little oil.','Cook the eggs to your preference and season with pepper.','Serve eggs and spinach on toast with a squeeze of lemon.'],keywords:['egg toast','spinach eggs','omelette']},
  {name:'Fortified oats with banana',emoji:'🥣',focus:'Energy · Fiber · Fortified nutrients',tags:['energy','breakfast','oats','banana','low energy','tired','vitamin d','b12'],diet:'vegetarian',meal:'Breakfast',portion:'1 bowl',calories:340,protein:13,carbs:58,fat:8,fiber:9,iron:3.4,vitamin_d:2.0,vitamin_c:9,vitamin_b12:0.8,folate:42,zinc:2.4,vitamin_a:65,vitamin_e:1.2,calcium:295,magnesium:118,ingredients:['½ cup rolled oats','1 cup fortified milk or soy drink','1 small banana','1 tbsp pumpkin seeds','Cinnamon'],steps:['Simmer oats with fortified milk or soy drink for 5–7 minutes.','Stir in cinnamon and half of the sliced banana.','Pour into a bowl and top with remaining banana and pumpkin seeds.','Check the drink label for its actual vitamin fortification.'],keywords:['oats','banana oats','porridge']},
  {name:'Salmon, egg and rice plate',emoji:'🍱',focus:'Vitamin D · Vitamin B12 · Protein',tags:['vitamin d','vitamin b12','b12','protein','salmon','fish','egg','low energy'],diet:'non-vegetarian',meal:'Dinner',portion:'1 plate',calories:475,protein:35,carbs:43,fat:17,fiber:4,iron:2.4,vitamin_d:10,vitamin_c:58,vitamin_b12:5.2,folate:76,zinc:1.8,vitamin_a:145,vitamin_e:2.6,calcium:86,magnesium:74,ingredients:['100 g salmon fillet','½ cup cooked rice','1 cup broccoli','Lemon and black pepper','1 tsp oil'],steps:['Season salmon with pepper and lemon.','Bake at 200°C for about 12–15 minutes, until fully cooked.','Steam broccoli until tender-crisp.','Serve salmon with rice and broccoli.'],keywords:['salmon plate','fish and rice','vitamin d meal']},
  {name:'Moong dal chilla with yogurt',emoji:'🫓',focus:'Plant protein · Iron · Folate',tags:['protein','iron','folate','moong','chilla','breakfast','vegetarian'],diet:'vegetarian',meal:'Breakfast',portion:'2 chillas',calories:330,protein:20,carbs:43,fat:8,fiber:9,iron:4.5,vitamin_d:0.1,vitamin_c:7,vitamin_b12:0.5,folate:125,zinc:1.9,vitamin_a:34,vitamin_e:1.3,calcium:94,magnesium:82,ingredients:['¾ cup soaked split moong dal','¼ onion, finely chopped','2 tbsp plain yogurt','Ginger, cumin and coriander','1 tsp oil'],steps:['Blend soaked moong dal with a little water, ginger and cumin into a pourable batter.','Mix in chopped onion and coriander.','Spread batter into two thin pancakes on a lightly oiled pan.','Cook both sides until golden and serve with yogurt.'],keywords:['moong dal chilla','lentil pancake']},
  {name:'Vegetable and chickpea burger',emoji:'🍔',focus:'Plant protein · Fiber · Iron',tags:['burger','plant protein','protein','fiber','iron','chickpea','lunch'],diet:'vegan',meal:'Lunch',portion:'1 burger',calories:420,protein:18,carbs:58,fat:13,fiber:12,iron:5.1,vitamin_d:0,vitamin_c:16,vitamin_b12:0,folate:138,zinc:2.1,vitamin_a:245,vitamin_e:1.6,calcium:74,magnesium:88,ingredients:['1 whole-grain burger bun','½ cup cooked chickpeas','¼ grated carrot','2 tbsp oats','Lettuce and tomato','Lemon, cumin and black pepper'],steps:['Mash chickpeas with carrot, oats, lemon and spices.','Shape into one patty and pan-cook with a little oil for 3–4 minutes per side.','Toast the bun lightly.','Assemble with lettuce and tomato; serve while warm.'],keywords:['burger','chickpea burger','veg burger','veggie burger']},
  {name:'Vegetable poha with peanuts',emoji:'🍲',focus:'Energy · Iron · Fiber',tags:['poha','flattened rice','breakfast','energy','iron','peanuts'],diet:'vegan',meal:'Breakfast',portion:'1 bowl',calories:330,protein:9,carbs:53,fat:10,fiber:6,iron:3.2,vitamin_d:0,vitamin_c:14,vitamin_b12:0,folate:48,zinc:1.2,vitamin_a:58,vitamin_e:2.1,calcium:34,magnesium:58,ingredients:['1 cup rinsed flattened rice (poha)','¼ cup peas','¼ onion, chopped','1 tbsp peanuts','½ tsp mustard seeds','Lemon and curry leaves'],steps:['Rinse poha briefly, drain, and let it soften for 5 minutes.','Toast peanuts; set them aside. Add mustard seeds and curry leaves to the pan.','Soften onion, add peas, then fold in poha and a pinch of turmeric.','Warm through for 3–4 minutes. Top with peanuts and lemon.'],keywords:['poha','kanda poha','flattened rice']},
];

function Goals({goals,planningTargets,onSave,totals}){
  const [form,setForm]=useState({...targets,...goals});useEffect(()=>setForm({...targets,...goals}),[goals]);const patch=(k,v)=>setForm(f=>({...f,[k]:v}));
  const [waterLiters,setWaterLiters]=useState(0);
  useEffect(()=>{
    try{ setWaterLiters((Number(window.localStorage.getItem(`nutrisense-water:${today}`))||0)*0.25); }
    catch{ setWaterLiters(0); }
  },[]);
  const t = planningTargets || targets;
  const microTargets = [
    ['Iron','iron',t.iron,'mg'],['Vitamin D','vitamin_d',t.vitamin_d,'µg'],['Vitamin C','vitamin_c',t.vitamin_c,'mg'],
    ['Vitamin B12','vitamin_b12',t.vitamin_b12,'µg'],['Folate','folate',t.folate,'µg DFE'],['Zinc','zinc',t.zinc,'mg'],
    ['Vitamin A','vitamin_a',t.vitamin_a,'µg RAE'],['Vitamin E','vitamin_e',t.vitamin_e,'mg'],['Calcium','calcium',t.calcium,'mg'],
    ['Magnesium','magnesium',t.magnesium,'mg'],
  ];
  return <><PageTitle eyebrow="YOUR GOALS" title="Set your daily targets" subtitle="Choose targets that help you stay mindful of your nutrition habits."/><div className="goals-layout"><section className="panel goals-form"><CardHeading icon={Target} title="Daily nutrition goals" sub="You can change these at any time."/><div className="goals-fields"><Field label="Energy target (kcal)"><input type="number" min="500" max="10000" value={form.calories} onChange={e=>patch('calories',Number(e.target.value))}/></Field><Field label="Protein target (g)"><input type="number" min="10" max="500" value={form.protein} onChange={e=>patch('protein',Number(e.target.value))}/></Field><Field label="Carbohydrates target (g)"><input type="number" min="10" max="1000" value={form.carbs} onChange={e=>patch('carbs',Number(e.target.value))}/></Field><Field label="Fiber target (g)"><input type="number" min="1" max="200" value={form.fiber} onChange={e=>patch('fiber',Number(e.target.value))}/></Field><Field label="Water goal (L)"><input type="number" min="0.2" max="10" step="0.1" value={form.water} onChange={e=>patch('water',Number(e.target.value))}/></Field><Field label="Focus"><select value={form.focus} onChange={e=>patch('focus',e.target.value)}><option>Balanced nutrition</option><option>Build healthier habits</option><option>More variety</option><option>Meet protein target</option><option>Stay hydrated</option></select></Field></div><Button icon={Check} onClick={()=>onSave(form)}>Save my goals</Button></section><section className="panel goal-progress"><CardHeading icon={Activity} title="Today’s progress" sub="Based on foods logged today"/><div className="goal-progress-list">{[['Calories',totals.calories||0,form.calories,'kcal'],['Protein',totals.protein||0,form.protein,'g'],['Carbohydrates',totals.carbs||0,form.carbs,'g'],['Fiber',totals.fiber||0,form.fiber,'g'],['Hydration',waterLiters,form.water,'L']].map(([name,v,tval,u])=><div className="goal-progress-item" key={name}><div><b>{name}</b><span>{Number(v).toFixed(1)} / {tval} {u}</span></div><div className="progress-track"><span style={{width:`${Math.min(100,Number(v)/Number(tval)*100)}%`}}/></div></div>)}</div><div className="goal-tip"><Sparkles size={17}/><span>Small, consistent habits are easier to sustain. Your goals are personal reminders, not clinical prescriptions.</span></div></section></div><section className="panel goals-rda-panel"><CardHeading icon={Sparkles} title="Personalized micronutrient daily targets" sub="Automatically tuned to your age and gender for deficiency screening"/><div className="goals-rda-grid">{microTargets.map(([label,key,targetVal,unit])=>{const val=Number(totals[key]||0);const pct=targetVal>0?Math.min(100,Math.round(val/targetVal*100)):0;return <article className="goals-rda-card" key={key}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><small>{label}</small><span className="pill">{pct}%</span></div><strong>{val.toFixed(1)} / {targetVal} {unit}</strong><div className="progress-track"><span style={{width:`${pct}%`}}/></div></article>})}</div></section><div className="medical-note"><ShieldCheck size={17}/> Goals are for general wellness tracking. Individual nutrition needs vary.</div></>;
}

function Reports({profile,entries,totals,assessments,labs,deficiencyModel,planningTargets,navigate}){
  const download=()=>{const header=['Food','Meal','Portion','Calories kcal','Protein g','Carbohydrates g','Fiber g','Fat g','Iron mg','Vitamin D μg','Vitamin C mg','Vitamin B12 μg','Folate μg DFE','Zinc mg','Vitamin A μg RAE','Vitamin E mg','Calcium mg','Magnesium mg','Date'];const rows=entries.map(e=>[e.food_name,e.meal_type,e.portion,e.calories,e.protein,e.carbs,e.fiber,e.fat,e.iron,e.vitamin_d,e.vitamin_c??'',e.vitamin_b12,e.folate??'',e.zinc??'',e.vitamin_a??'',e.vitamin_e??'',e.calcium??'',e.magnesium??'',e.entry_date]);const csv=[header,...rows].map(row=>row.map(x=>`"${String(x??'').replaceAll('"','""')}"`).join(',')).join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download=`nutrisense-diary-${today}.csv`;a.click();URL.revokeObjectURL(url)};
  const activeRisks = (deficiencyModel?.cards||[]).filter(c=>c.estimate?.risk_score!=null);
  const t = planningTargets || targets;
  const summaryRows = [
    ['Calories',totals.calories,'kcal',t.calories],['Protein',totals.protein,'g',t.protein],
    ['Carbohydrates',totals.carbs,'g',t.carbs],['Fat',totals.fat,'g',t.fat],
    ['Fiber',totals.fiber,'g',t.fiber],['Iron',totals.iron,'mg',t.iron],
    ['Vitamin D',totals.vitamin_d,'μg',t.vitamin_d],['Vitamin C',totals.vitamin_c,'mg',t.vitamin_c],
    ['Vitamin B12',totals.vitamin_b12,'μg',t.vitamin_b12],['Folate',totals.folate,'µg',t.folate],
    ['Zinc',totals.zinc,'mg',t.zinc],['Vitamin A',totals.vitamin_a,'µg',t.vitamin_a],
    ['Vitamin E',totals.vitamin_e,'mg',t.vitamin_e],['Calcium',totals.calcium,'mg',t.calcium],
    ['Magnesium',totals.magnesium,'mg',t.magnesium],
  ];
  const latestLabs = latestLabResults(labs);
  const bmi = Number(profile?.weight)/((Number(profile?.height)/100)**2);
  return <><PageTitle eyebrow="YOUR REPORTS" title="Nutrition reports" subtitle="Review today’s logged totals, active risk scores, and export or print a doctor-ready report." action={<div className="report-header-actions"><Button kind="secondary" icon={Printer} onClick={()=>window.print()}>Print / Save PDF</Button><Button kind="secondary" icon={Download} onClick={download}>Export diary CSV</Button></div>}/><div className="print-report-sheet"><strong>NutriSense AI — Personal Nutrition &amp; Screening Summary</strong><span>{profile?.name || 'Member'} · {profile?.age || '—'} yrs · {profile?.gender || '—'} · BMI {Number.isFinite(bmi)?bmi.toFixed(1):'—'} · Diet: {profile?.diet || '—'} · Generated {today}</span></div><div className="report-stat-grid">{[['Foods logged',entries.length,'Today'],['Calories',`${Number(totals.calories||0).toFixed(0)} kcal`,'Estimated'],['Screening scores',activeRisks.length,'Live ML & dietary'],['Lab values',labs.length,'Saved']].map(([a,b,c])=><div className="panel report-stat" key={a}><small>{a}</small><b>{b}</b><span>{c}</span></div>)}</div><div className="report-stack"><section className="panel report-table"><CardHeading icon={Utensils} title="Today’s food diary" sub={new Date().toLocaleDateString('en-IN',{dateStyle:'long'})}/>{entries.length?<div className="table-wrap"><table><thead><tr><th>Food</th><th>Meal</th><th>Portion</th><th>Energy</th><th>Protein</th><th>Carbohydrates</th><th>Fiber</th><th>Iron</th><th>Vitamin D</th><th>Vitamin B12</th></tr></thead><tbody>{entries.map(e=><tr key={e.id}><td>{e.food_name}</td><td>{e.meal_type}</td><td>{e.portion}</td><td>{e.calories} kcal</td><td>{e.protein} g</td><td>{e.carbs} g</td><td>{e.fiber} g</td><td>{e.iron} mg</td><td>{e.vitamin_d} μg</td><td>{e.vitamin_b12} μg</td></tr>)}</tbody></table></div>:<div className="empty-state small-empty"><span>📊</span><b>No meals logged for today yet</b><small>Log meals in Food Diary to populate today&apos;s nutrient table, or review your saved health assessments ({assessments.length} check-ins, {labs.length} labs).</small><div style={{display:'flex',gap:8,marginTop:12,flexWrap:'wrap',justifyContent:'center'}}><Button icon={Plus} onClick={()=>navigate('Food Diary')}>Log a meal</Button><Button kind="secondary" onClick={()=>navigate('Health Assessments')}>View Assessments</Button></div></div>}</section><section className="panel"><CardHeading icon={FileText} title="Daily nutrient summary" sub="Estimated totals from your diary across all 15 tracked nutrients"/><div className="report-summary-grid">{summaryRows.map(([name,val,unit,refVal])=>{const num=Number(val||0);const pct=refVal>0?Math.min(100,Math.round(num/refVal*100)):0;return <div className="report-summary-tile" key={name}><small>{name}</small><strong>{num.toFixed(name==='Calories'?0:1)} {unit}</strong><div className="progress-track"><span style={{width:`${pct}%`}}/></div></div>})}</div><div className="medical-note compact-note">These values are estimates and may not reflect exact ingredients.</div></section><div className="report-bottom-grid"><section className="panel"><CardHeading icon={Heart} title="Active deficiency screening snapshot" sub="Live ML biomarker &amp; dietary adequacy risk scores" action={<button className="link-button" onClick={()=>navigate('Health Assessments')}>Open Assessments <ArrowRight size={14}/></button>}/>{activeRisks.length?<div className="dashboard-micro-pills">{activeRisks.map(card=><span className="dashboard-micro-pill" key={card.key}><b>{card.title}:</b> {(card.estimate.risk_score*100).toFixed(1)}%</span>)}</div>:<p className="muted" style={{margin:0}}>Complete your profile and diary to view active screening percentages.</p>}</section><section className="panel"><CardHeading icon={FileHeart} title="Latest labs &amp; check-ins" sub={`${assessments.length} symptom check-ins · ${labs.length} total lab records`} action={<button className="link-button" onClick={()=>navigate('Health Assessments')}>Manage labs <ArrowRight size={14}/></button>}/>{latestLabs.length?<div className="dashboard-micro-pills">{latestLabs.slice(0,6).map(item=><span className="dashboard-micro-pill" key={item.id}><b>{item.marker}:</b> {item.value} {item.unit||''}</span>)}</div>:<p className="muted" style={{margin:0}}>No blood test results uploaded yet.</p>}</section></div></div></>;
}

function ProfilePage({profile,editing,setEditing,avatarPhoto,onAvatarClick,onRemoveAvatar,onSave}){
  const [form,setForm]=useState(profile);useEffect(()=>setForm(profile),[profile]);const patch=(k,v)=>setForm(f=>({...f,[k]:v}));
  const bmi = Number(profile.weight)/((Number(profile.height)/100)**2);
  const bmiPct = Number.isFinite(bmi) ? Math.min(96, Math.max(4, ((bmi - 14) / (36 - 14)) * 100)) : 50;
  const bmiCategory = !Number.isFinite(bmi) ? 'Unavailable' : bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight' : 'Higher BMI';
  return <><PageTitle eyebrow="YOUR ACCOUNT" title="Profile" subtitle="Review and update your health profile and food preferences." action={!editing&&<Button kind="secondary" icon={Settings} onClick={()=>setEditing(true)}>Edit profile</Button>}/><div className="profile-layout"><section className="panel profile-card"><div className="profile-identity"><button type="button" className="avatar large-avatar profile-photo-button" onClick={onAvatarClick} title="Click to upload your profile photo" aria-label="Upload profile photo">{avatarPhoto?<span className="avatar-photo-crop"><img src={avatarPhoto} alt="Profile photo"/></span>:<span className="avatar-gender-default">{String(profile.gender||'').toLowerCase()==='female'?'👩':String(profile.gender||'').toLowerCase()==='male'?'👨':<UserRound size={23}/>}</span>}<span className="avatar-upload-badge"><Upload size={12}/></span></button><div><h2>{profile.name}</h2><p>Your personal nutrition profile</p>{avatarPhoto&&<button type="button" className="text-button" style={{padding:0,marginTop:4,fontSize:12}} onClick={onRemoveAvatar}>Remove photo</button>}</div><Pill><CheckCircle2 size={13}/> Profile complete</Pill></div>{editing?<><div className="form-grid profile-fields"><Field label="Full name"><input value={form.name} onChange={e=>patch('name',e.target.value)} required/></Field><Field label="Age"><input type="number" value={form.age} onChange={e=>patch('age',e.target.value)}/></Field><Field label="Gender"><select value={form.gender} onChange={e=>patch('gender',e.target.value)}><option>Prefer not to say</option><option>Female</option><option>Male</option><option>Non-binary</option></select></Field><Field label="Height (cm)"><input type="number" value={form.height} onChange={e=>patch('height',e.target.value)}/></Field><Field label="Weight (kg)"><input type="number" value={form.weight} onChange={e=>patch('weight',e.target.value)}/></Field><Field label="Activity level"><select value={form.activity} onChange={e=>patch('activity',e.target.value)}><option>Sedentary</option><option>Light</option><option>Moderate</option><option>Active</option></select></Field><Field label="Diet preference"><select value={form.diet} onChange={e=>patch('diet',e.target.value)}><option>No preference</option><option>Vegetarian</option><option>Vegan</option><option>Eggetarian</option><option>Non-vegetarian</option></select></Field><Field label="Goal"><select value={form.goal} onChange={e=>patch('goal',e.target.value)}><option>Balanced nutrition</option><option>Build healthier habits</option><option>Weight management</option><option>Improve energy</option><option>Support a nutrient goal</option></select></Field><Field label="Allergies and restrictions" wide><textarea value={form.allergies} onChange={e=>patch('allergies',e.target.value)} rows="2"/></Field><Field label="Health conditions" wide><textarea value={form.conditions} onChange={e=>patch('conditions',e.target.value)} rows="2"/></Field></div><div className="profile-actions"><Button kind="secondary" onClick={()=>{setForm(profile);setEditing(false)}}>Cancel</Button><Button icon={Check} onClick={async()=>{await onSave(form,false);setEditing(false)}}>Save changes</Button></div></>:<div className="profile-detail-grid">{[['Age',`${profile.age} years`],['Gender',profile.gender],['Height',`${profile.height} cm`],['Weight',`${profile.weight} kg`],['Activity level',profile.activity],['Diet preference',profile.diet],['Goal',profile.goal],['Allergies',profile.allergies||'None added'],['Health conditions',profile.conditions||'None added']].map(([a,b])=><div key={a}><small>{a}</small><b>{b}</b></div>)}</div>}</section><section className="panel account-card"><CardHeading icon={ShieldCheck} title="Health snapshot &amp; privacy" sub="BMI indicator, dietary preferences, and privacy"/><div className="bmi-gauge-box"><div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><b>Estimated BMI: {Number.isFinite(bmi)?bmi.toFixed(1):'—'}</b><Pill tone={bmiCategory==='Healthy range'?'green':'amber'}>{bmiCategory}</Pill></div><div className="bmi-gauge-track"><span className="bmi-gauge-pin" style={{left:`${bmiPct}%`}}/></div><div style={{display:'flex',justifyContent:'space-between',fontSize:10}} className="muted"><span>&lt;18.5</span><span>18.5–24.9</span><span>25–29.9</span><span>30+</span></div></div><div className="dashboard-micro-pills" style={{marginTop:12}}><span className="dashboard-micro-pill"><b>Diet:</b> {profile.diet||'No preference'}</span><span className="dashboard-micro-pill"><b>Activity:</b> {profile.activity||'Moderate'}</span><span className="dashboard-micro-pill"><b>Allergies:</b> {profile.allergies||'None'}</span></div><div className="privacy-item" style={{marginTop:12}}><ShieldCheck size={18}/><span><b>Your profile is private</b><small>This platform stores records strictly scoped to the signed-in account.</small></span></div><div className="privacy-item"><FileHeart size={18}/><span><b>Health data stays in your account</b><small>Only submit information you choose to store.</small></span></div></section></div></>;
}

function SettingsPage({notify,theme,toggleTheme,onDeleteAccount}){
  const [curPassword,setCurPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [pwBusy,setPwBusy]=useState(false);
  const [pwMsg,setPwMsg]=useState('');
  const [pwErr,setPwErr]=useState('');
  const [deleteOpen,setDeleteOpen]=useState(false);
  const [deleteConfirm,setDeleteConfirm]=useState('');
  const [deletePassword,setDeletePassword]=useState('');
  const [deleteBusy,setDeleteBusy]=useState(false);
  const [deleteErr,setDeleteErr]=useState('');

  const updatePassword = async (event) => {
    event.preventDefault();
    setPwErr(''); setPwMsg('');
    if (newPassword !== confirmPassword) { setPwErr('New passwords do not match.'); return; }
    setPwBusy(true);
    try {
      const res = await api('/api/auth/change-password',{method:'POST',body:JSON.stringify({current_password:curPassword,new_password:newPassword})});
      setCurPassword(''); setNewPassword(''); setConfirmPassword('');
      setPwMsg(res.message || 'Password updated successfully.');
      notify?.('Password updated.');
    } catch(e) {
      setPwErr(e.message);
    } finally {
      setPwBusy(false);
    }
  };

  const handleDeleteAccount = async (event) => {
    event.preventDefault();
    setDeleteErr('');
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') {
      setDeleteErr('Type DELETE to confirm permanent account deletion.');
      return;
    }
    setDeleteBusy(true);
    try {
      await onDeleteAccount(deletePassword);
    } catch(e) {
      setDeleteErr(e.message || 'Could not delete your account.');
      setDeleteBusy(false);
    }
  };

  return <><PageTitle eyebrow="PREFERENCES" title="Settings" subtitle="Manage appearance, password security, and account controls."/><div className="settings-layout"><div className="settings-col"><section className="panel settings-card"><CardHeading icon={Settings} title="Appearance &amp; AI engine" sub="Saved display theme and active privacy/screening architecture."/><div className="setting-row"><div><b>Dark mode theme</b><small>Switch between luminous light and deep aurora dark mode.</small></div><button className={`toggle ${theme==='dark'?'toggle-on':''}`} role="switch" aria-checked={theme==='dark'} onClick={toggleTheme}><i/></button></div><div className="privacy-item"><ShieldCheck size={18}/><span><b>Encrypted &amp; private to your account</b><small>Your food diary entries, lab reports, and health assessments stay scoped strictly to your signed-in account.</small></span></div><div className="privacy-item"><Sparkles size={18}/><span><b>ML Biomarker Models</b><small>Vitamin D (Bayesian cotinine + SHAP), Vitamin C (SHAP), Iron/Ferritin CBC (SHAP).</small></span></div><div className="privacy-item"><Activity size={18}/><span><b>10-Micronutrient Adequacy Engine</b><small>Real-time intake gap + symptom + lab range screening for B12, Folate, Zinc, A, E, Calcium, Magnesium.</small></span></div></section><section className="panel settings-card settings-danger-card"><CardHeading icon={Trash2} title="Delete account" sub="Permanently remove your account and all stored health data."/><div className="settings-danger-box"><p className="settings-danger-copy">Deleting your account erases your profile, food diary, lab reports, symptom assessments, goals, and 7-day meal plans permanently. This cannot be undone.</p>{!deleteOpen ? <div className="settings-danger-trigger"><button type="button" className="button danger-button" onClick={()=>{setDeleteOpen(true);setDeleteErr('');}}><Trash2 size={15}/> Delete account</button></div> : <form onSubmit={handleDeleteAccount} className="settings-password-form"><Field label="Type DELETE to confirm"><input type="text" placeholder="DELETE" value={deleteConfirm} onChange={e=>setDeleteConfirm(e.target.value)} required/></Field><Field label="Account password"><input type="password" placeholder="Enter your password" value={deletePassword} onChange={e=>setDeletePassword(e.target.value)} autoComplete="current-password" required/></Field>{deleteErr && <div className="error-banner settings-banner"><CircleAlert size={16}/><span>{deleteErr}</span></div>}<div className="settings-danger-actions"><Button kind="secondary" disabled={deleteBusy} onClick={()=>{setDeleteOpen(false);setDeleteConfirm('');setDeletePassword('');setDeleteErr('');}}>Cancel</Button><button type="submit" className="button danger-button" disabled={deleteBusy || deleteConfirm.trim().toUpperCase()!=='DELETE' || !deletePassword}><Trash2 size={15}/> {deleteBusy?'Deleting…':'Permanently delete'}</button></div></form>}</div></section></div><div className="settings-col"><section className="panel settings-card settings-security-card"><CardHeading icon={ShieldCheck} title="Change password" sub="Update your account password. Other active sessions are signed out automatically."/><form onSubmit={updatePassword} className="settings-password-form"><Field label="Current password"><input type="password" placeholder="Enter current password" value={curPassword} onChange={e=>setCurPassword(e.target.value)} autoComplete="current-password" required/></Field><Field label="New password"><input type="password" placeholder="At least 8 characters" value={newPassword} onChange={e=>setNewPassword(e.target.value)} autoComplete="new-password" minLength="8" required/></Field><Field label="Confirm new password"><input type="password" placeholder="Re-enter new password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} autoComplete="new-password" minLength="8" required/></Field>{pwMsg && <div className="success-banner settings-banner"><CheckCircle2 size={16}/><span>{pwMsg}</span></div>}{pwErr && <div className="error-banner settings-banner"><CircleAlert size={16}/><span>{pwErr}</span></div>}<div className="settings-pw-actions"><Button type="submit" icon={Check} disabled={pwBusy}>{pwBusy?'Updating…':'Update password'}</Button></div></form></section></div></div></>;
}

function LegalModal({kind,onClose}){
  useEffect(()=>{const h=e=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h)},[onClose]);
  const isPrivacy=kind==='privacy';
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="food-modal legal-modal" role="dialog" aria-modal="true" aria-label={isPrivacy?'Privacy Policy':'Terms of Use'}><div className="modal-head"><div><span className="eyebrow">TRANSPARENCY &amp; COMPLIANCE</span><h2>{isPrivacy?'Privacy Policy':'Terms of Use'}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X/></button></div><div className="legal-modal-body">{isPrivacy ? <>
    <p><b>Data we store:</b> Account email, scrypt-hashed password, health profile (age, height, weight, diet, allergies, conditions, goals), food diary logs, symptom check-ins, lab values, and risk score snapshots.</p>
    <p><b>Access &amp; security:</b> All records are strictly scoped to your signed-in account using HttpOnly session cookies. Passwords are salted and hashed with scrypt and never stored or displayed in plain text.</p>
    <p><b>Report uploads &amp; third-party APIs:</b> Uploaded lab files (PDF/DOCX/TXT) are parsed in memory and never retained on disk—only the marker values you review and save are stored. Food/recipe searches query USDA FoodData Central, OpenFoodFacts, and TheMealDB without sending your personal identity.</p>
    <p><b>Your rights &amp; retention:</b> You can edit or delete individual logs anytime, export your food diary to CSV or PDF, or permanently erase your entire account and health data from <b>Settings → Delete account</b>. To keep stored data clean, accounts with no login or activity for 60 days (2 months) are automatically deleted.</p>
  </> : <>
    <p><b>Informational screening only:</b> NutriSense AI provides nutrition estimates, dietary gap tracking, and research-derived biomarker risk screening (Vitamin D, Vitamin C, Iron/Ferritin CBC, plus dietary adequacy rules). Scores and food recommendations are <b>not a medical diagnosis</b> and do not replace a qualified clinician.</p>
    <p><b>Lab &amp; allergy safety:</b> Always verify uploaded blood test numbers against your lab report and check recipe/meal ingredients against your personal allergies and clinician-prescribed diets.</p>
    <p><b>Account responsibility:</b> Keep your account credentials secure and verify your email address for password recovery notices.</p>
  </>}</div><div className="modal-actions"><Button onClick={onClose}>Close</Button></div></section></div>;
}

function ManualFoodModal({initialMeal,initialName,onClose,onSave}){
  const [form,setForm]=useState({meal_type:initialMeal||'Lunch',portion:'1 serving',food_name:initialName||'',calories:'',protein:'',carbs:'',fiber:'',fat:'',iron:'',vitamin_d:'',vitamin_c:'',vitamin_b12:'',folate:'',zinc:'',vitamin_a:'',vitamin_e:'',calcium:'',magnesium:''});
  const [error,setError]=useState('');const [saving,setSaving]=useState(false);
  const patch=(key,value)=>setForm(current=>({...current,[key]:value}));
  const nutrients=[['calories','Calories (kcal)'],['protein','Protein (g)'],['carbs','Carbohydrates (g)'],['fiber','Fiber (g)'],['fat','Fat (g)'],['iron','Iron (mg)'],['vitamin_d','Vitamin D (μg)'],['vitamin_c','Vitamin C (mg)'],['vitamin_b12','Vitamin B12 (μg)'],['folate','Folate (μg DFE)'],['zinc','Zinc (mg)'],['vitamin_a','Vitamin A (μg RAE)'],['vitamin_e','Vitamin E (mg)'],['calcium','Calcium (mg)'],['magnesium','Magnesium (mg)']];
  const nullableKeys=new Set(['vitamin_c','folate','zinc','vitamin_a','vitamin_e','calcium','magnesium']);
  const submit=async event=>{event.preventDefault();setError('');if(!form.food_name.trim()){setError('Enter a food or dish name.');return}setSaving(true);try{const value={...form,food_name:form.food_name.trim(),portion:form.portion.trim()||'1 serving',recorded_nutrients:nutrients.filter(([key])=>form[key]!=='').map(([key])=>key)};for(const [key] of nutrients)value[key]=nullableKeys.has(key) && value[key]==='' ? null : Number(value[key])||0;await onSave(value)}catch(e){setError(e.message||'Could not save this food. Try again.')}finally{setSaving(false)}};
  useEffect(()=>{const handler=e=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[onClose]);
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><form className="food-modal manual-food-modal" onSubmit={submit}><div className="modal-head"><div className="manual-food-heading"><span className="heading-icon"><Utensils size={19}/></span><div><span className="eyebrow">CUSTOM FOOD ENTRY</span><h2>Log a meal</h2><p>Enter a homemade dish and its estimated nutrients.</p></div></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X/></button></div><div className="manual-food-top-fields"><Field label="Meal slot"><select value={form.meal_type} onChange={e=>patch('meal_type',e.target.value)}><option>Breakfast</option><option>Lunch</option><option>Snacks</option><option>Dinner</option></select></Field><Field label="Portion / weight"><input value={form.portion} onChange={e=>patch('portion',e.target.value)} placeholder="e.g., 1 bowl · 180 g" maxLength={100}/></Field></div><Field label="Food / dish name"><input value={form.food_name} onChange={e=>patch('food_name',e.target.value)} placeholder="e.g., Homemade dal tadka with jeera rice" maxLength={120} autoFocus required/></Field><div className="manual-nutrient-heading"><b>Nutrition per portion</b><small>Enter the values for the serving you are logging. Leave unknown values blank.</small></div><div className="manual-nutrient-grid">{nutrients.map(([key,label])=><Field key={key} label={label}><input type="number" min="0" step="any" value={form[key]} onChange={e=>patch(key,e.target.value)} placeholder="0"/></Field>)}</div>{error&&<p className="inline-error">{error}</p>}<div className="modal-actions"><Button kind="secondary" type="button" onClick={onClose}>Cancel</Button><Button icon={Check} type="submit" disabled={saving}>{saving?'Saving…':'Save to Food Diary'}</Button></div></form></div>;
}

function FoodModal({food,onClose,onAdd}){
  const [meal,setMeal]=useState(food?.category==='Snacks'?'Snacks':food?.category||'Breakfast');const [measurement,setMeasurement]=useState('portion');const [quantity,setQuantity]=useState(food?.suggested_servings ?? 1);const [vitaminC,setVitaminC]=useState(null);const [error,setError]=useState('');const name=food?.food_name||food?.name||'Food';const per100=Number(food?.nutrition_basis_g)>0;const basis=per100?Number(food.nutrition_basis_g):100;const amount=Math.max(0,Number(quantity)||0);const grams=measurement==='grams'?amount:basis*amount;const multiplier=per100?grams/basis:amount;const scaleNullable=(val)=>val==null ? null : Number(val)*multiplier;const scaledFood={...food,calories:Number(food?.calories||0)*multiplier,protein:Number(food?.protein||0)*multiplier,carbs:Number(food?.carbs||0)*multiplier,fat:Number(food?.fat||0)*multiplier,fiber:Number(food?.fiber||0)*multiplier,iron:Number(food?.iron||0)*multiplier,vitamin_d:Number(food?.vitamin_d||0)*multiplier,vitamin_c:vitaminC===null ? scaleNullable(food?.vitamin_c) : (vitaminC==='' ? null : Number(vitaminC)*multiplier),vitamin_b12:Number(food?.vitamin_b12||0)*multiplier,folate:scaleNullable(food?.folate),zinc:scaleNullable(food?.zinc),vitamin_a:scaleNullable(food?.vitamin_a),vitamin_e:scaleNullable(food?.vitamin_e),calcium:scaleNullable(food?.calcium),magnesium:scaleNullable(food?.magnesium)};
  useEffect(()=>{setMeal(food?.category==='Snacks'?'Snacks':food?.category==='Lunch'||food?.category==='Dinner'?food.category:'Breakfast');setMeasurement('portion');setQuantity(food?.suggested_servings ?? 1);setVitaminC(null);setError('')},[food]);
  useEffect(()=>{const handler=e=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[onClose]);
  const mealSlots=['Breakfast','Lunch','Snacks','Dinner'];
  const basePortion=String(food?.portion||'standard serving').replace(/^\s*\d+(?:\.\d+)?\s*[×x]\s*/i,'');
  const portionLabel=measurement==='grams'?`${Math.round(grams)} g`:`${amount} × ${basePortion}`;
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><div className="food-modal food-portion-modal"><div className="modal-head"><div className="portion-food-title"><FoodPhoto food={food} alt={name} loading="eager"/><div><h2>{name}</h2><small>Base serving: {basePortion} · {Number(food?.calories||0).toFixed(0)} kcal</small></div></div><button className="icon-button" onClick={onClose} aria-label="Close"><X/></button></div>
    <div className="portion-block"><b>Assign to meal</b><div className="portion-meal-tabs">{mealSlots.map(slot=><button className={meal===slot?'selected':''} key={slot} onClick={()=>setMeal(slot)}>{slot}</button>)}</div></div>
    <div className="portion-input-grid"><Field label="Portion measurement"><select value={measurement} onChange={e=>{setMeasurement(e.target.value);setQuantity(e.target.value==='grams'?Math.round(grams):1)}}><option value="portion">Standard serving ({basePortion})</option>{per100&&<option value="grams">Grams</option>}</select></Field><Field label={measurement==='grams'?'Quantity (grams)':'Quantity (servings)'}><div className="quantity-control"><button onClick={()=>setQuantity(v=>Math.max(measurement==='grams'?1:.25,Number(v)-(measurement==='grams'?10:.25)))} aria-label="Decrease quantity">−</button><input type="number" min={measurement==='grams'?1:.25} max={measurement==='grams'?5000:20} step={measurement==='grams'?1:.25} value={quantity} onChange={e=>setQuantity(e.target.value)}/><button onClick={()=>setQuantity(v=>Math.min(measurement==='grams'?5000:20,Number(v)+(measurement==='grams'?10:.25)))} aria-label="Increase quantity">+</button></div></Field></div>
    <div className="quick-portion-box"><div className="quick-portion-head"><span>Quick portion multipliers</span><b>{portionLabel}</b></div><div className="quick-portion-options">{[.5,1,1.5,2,2.5].map(n=><button key={n} className={Number(quantity)===n&&measurement!=='grams'?'selected':''} onClick={()=>{setMeasurement('portion');setQuantity(n)}}>{n}×</button>)}</div>{measurement==='grams'?<input className="portion-range" type="range" min="1" max="1000" step="1" value={Math.min(1000,Number(quantity)||0)} onChange={e=>setQuantity(e.target.value)}/>:<input className="portion-range" type="range" min="0.25" max="5" step="0.25" value={Math.min(5,Number(quantity)||0)} onChange={e=>setQuantity(e.target.value)}/>}</div>
    <div className="scaled-nutrition"><div className="scaled-nutrition-head"><span>Scaled nutrition breakdown</span><b>{Math.round(scaledFood.calories||0)} kcal</b></div><div className="scaled-nutrition-grid">{[['Protein',scaledFood.protein,'g','protein'],['Carbs',scaledFood.carbs,'g','carbs'],['Fiber',scaledFood.fiber,'g','fiber'],['Fat',scaledFood.fat,'g','fat'],['Iron',scaledFood.iron,'mg','iron'],['Vit D',scaledFood.vitamin_d,'μg','vitd'],['Vit B12',scaledFood.vitamin_b12,'μg','b12'],...(scaledFood.vitamin_c!=null?[['Vit C',scaledFood.vitamin_c,'mg','vitd']]:[]),...(scaledFood.folate!=null?[['Folate',scaledFood.folate,'µg','protein']]:[]),...(scaledFood.zinc!=null?[['Zinc',scaledFood.zinc,'mg','iron']]:[]),...(scaledFood.vitamin_a!=null?[['Vit A',scaledFood.vitamin_a,'µg','vitd']]:[]),...(scaledFood.vitamin_e!=null?[['Vit E',scaledFood.vitamin_e,'mg','fiber']]:[]),...(scaledFood.calcium!=null?[['Calcium',scaledFood.calcium,'mg','b12']]:[]),...(scaledFood.magnesium!=null?[['Mag',scaledFood.magnesium,'mg','protein']]:[])].map(([label,value,unit,style])=><div className={`scaled-nutrient ${style}`} key={label}><small>{label}</small><b>{Number(value||0).toFixed(1)}<i>{unit}</i></b></div>)}</div></div>
    <Field label={per100?'Vitamin C per 100 g (mg)':'Vitamin C per standard serving (mg)'}>
      <input type="number" min="0" step="any" value={vitaminC ?? food?.vitamin_c ?? ''} placeholder="Unknown"
        onChange={e=>setVitaminC(e.target.value)}/>
    </Field>
    {error&&<p className="inline-error">{error}</p>}<div className="modal-actions"><Button kind="secondary" onClick={onClose}>Cancel</Button><Button icon={Check} onClick={async()=>{try{if(!amount)throw new Error('Enter a portion amount greater than zero.');const recordedNutrients=['calories','protein','carbs','fat','fiber','iron','vitamin_d','vitamin_c','vitamin_b12','folate','zinc','vitamin_a','vitamin_e','calcium','magnesium']
      .filter(key=>key==='vitamin_c' ? scaledFood.vitamin_c!=null :
        Array.isArray(food?.recorded_nutrients) ? (food.recorded_nutrients.includes(key) && scaledFood[key]!=null) : (['folate','zinc','vitamin_a','vitamin_e','calcium','magnesium'].includes(key) ? scaledFood[key]!=null : (Number(food?.[key])>0 || (scaledFood[key]!=null && (key==='calories'||key==='protein'||key==='carbs'||key==='fat'||key==='fiber'||key==='iron'||food?.source==='openfoodfacts_barcode'||food?.source==='recipe_studio')))));
      await onAdd({...scaledFood,food_name:name,portion:portionLabel,recorded_nutrients:recordedNutrients},meal)}catch(e){setError(e.message)}}}>{food?._replace_entry_id?`Update ${meal}`:`Add to ${meal}`}</Button></div>
  </div></div>;
}

