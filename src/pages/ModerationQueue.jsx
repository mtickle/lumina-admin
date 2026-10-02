import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Check, Archive, Edit3, X, ChevronLeft, ChevronRight, FileText, Code, Image as ImageIcon, Search, Loader2 } from 'lucide-react';
import ReviewCard from '../components/ReviewCard';

export default function ModerationQueue() {
    const [queue, setQueue] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [loading, setLoading] = useState(true);

    // Controls
    const [statusFilter, setStatusFilter] = useState('pending');
    const [typeFilter, setTypeFilter] = useState('ALL');
    const [page, setPage] = useState(1);
    const pageSize = 12;

    // Editing State
    const [editingCard, setEditingCard] = useState(null);
    const [editPayload, setEditPayload] = useState('');
    const [deepDiveText, setDeepDiveText] = useState('');
    const [activeTab, setActiveTab] = useState('json'); // 'json' | 'deepdive' | 'image'
    const [imageSearchTerm, setImageSearchTerm] = useState('');
    const [isSearchingImage, setIsSearchingImage] = useState(false);
    const [imageSearchResults, setImageSearchResults] = useState([]);

    useEffect(() => {
        fetchQueue();
    }, [statusFilter, typeFilter, page]);

    const fetchQueue = async () => {
        setLoading(true);

        let query = supabase
            .from('feed_cards')
            .select('*', { count: 'exact' })
            .eq('active', true);

        if (statusFilter === 'pending') query = query.eq('is_approved', false);
        if (statusFilter === 'approved') query = query.eq('is_approved', true);
        if (typeFilter !== 'ALL') query = query.eq('card_type', typeFilter);

        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        const { data, count, error } = await query
            .order('created_at', { ascending: false })
            .range(from, to);

        if (!error && data) {
            setQueue(data);
            setTotalCount(count);
        }
        setLoading(false);
    };

    const approveCard = async (id) => {
        console.log(`Attempting to approve card: ${id}`);
        const { error } = await supabase.from('feed_cards').update({ is_approved: true }).eq('id', id).select();
        if (error) alert(`Approval failed: ${error.message}`);
        else fetchQueue();
    };

    const inactivateCard = async (id) => {
        if (!window.confirm("Inactivate this card? It will be hidden from the feed but remain in the database.")) return;
        const { error } = await supabase.from('feed_cards').update({ active: false, is_approved: false }).eq('id', id).select();
        if (error) alert(`Inactivation failed: ${error.message}`);
        else fetchQueue();
    };

    const openEditModal = async (card) => {
        // Open the modal immediately with base JSON so the UI feels snappy
        setEditingCard(card);
        setEditPayload(JSON.stringify(card.payload, null, 2));

        setImageSearchTerm(card.metadata_anchor || card.payload?.title || '');
        setImageSearchResults([]);

        // Temporarily show loading text in the deep dive tab
        setDeepDiveText('Fetching deep dive content...');
        setActiveTab('json'); // Default to JSON while it fetches

        // If the payload says it has a deep dive, fetch it from the secondary table
        if (card.payload?.hasDeepDive) {
            const { data, error } = await supabase
                .from('deep_dives')
                .select('content_markdown')
                .eq('card_id', card.id)
                .maybeSingle();

            if (data && data.content_markdown) {
                setDeepDiveText(data.content_markdown);
            } else {
                setDeepDiveText('');
            }
        } else {
            setDeepDiveText('');
        }
    };

    const saveEdit = async () => {
        try {
            const updatedPayload = JSON.parse(editPayload);
            const hasContent = deepDiveText.trim().length > 0 && deepDiveText !== 'Fetching deep dive content...';

            // 1. Update the payload boolean indicator
            updatedPayload.hasDeepDive = hasContent;

            // 2. Save the feed_card record
            const { error: cardError } = await supabase
                .from('feed_cards')
                .update({ payload: updatedPayload })
                .eq('id', editingCard.id);

            if (cardError) throw cardError;

            // 3. Handle the deep_dives table relation
            if (hasContent) {
                const { error: ddError } = await supabase
                    .from('deep_dives')
                    .upsert({
                        card_id: editingCard.id,
                        content_markdown: deepDiveText
                    }, { onConflict: 'card_id' });

                if (ddError) throw ddError;
            } else {
                await supabase
                    .from('deep_dives')
                    .delete()
                    .eq('card_id', editingCard.id);
            }

            setEditingCard(null);
            fetchQueue();
        } catch (e) {
            console.error("Save Error:", e);
            alert("Save failed. Ensure JSON is valid and your database connection is active.");
        }
    };

    const totalPages = Math.ceil(totalCount / pageSize);
    const cardTypes = ['ALL', 'PERSON', 'PLACE', 'VERSE', 'INSPIRATIONAL', 'EVENT'];

    // Helper to safely extract the image URL for the preview tab
    const getImageUrl = () => {
        try {
            const payload = JSON.parse(editPayload);

            return payload?.bgUrl ||             // Your actual schema key
                editingCard?.image_url ||
                payload?.imageUrl ||
                payload?.image_url ||
                payload?.image ||
                null;
        } catch {
            return null;
        }
    };
    console.log(import.meta.env)
    const searchPexels = async () => {
        if (!imageSearchTerm.trim()) return;

        setIsSearchingImage(true);
        try {
            // Safely grab the key from Vite env
            const pexelsKey = import.meta.env.VITE_PEXELS_API_KEY || 'xHNnO2E74pK3wbhqTFkfalpf00BpIdGARswMZcFEBzWMP6iloSY7GRcc';

            if (!pexelsKey) {
                alert("Missing VITE_PEXELS_API_KEY in environment variables.");
                return;
            }

            const res = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(imageSearchTerm)}&per_page=12&orientation=landscape`, {
                headers: { Authorization: pexelsKey }
            });

            const data = await res.json();
            if (data.photos) {
                setImageSearchResults(data.photos);
            }
        } catch (error) {
            console.error("Pexels search failed:", error);
        } finally {
            setIsSearchingImage(false);
        }
    };

    const selectNewImage = (imageUrl) => {
        try {
            const payload = JSON.parse(editPayload);

            // Smart update: Overwrite whichever key the payload actually uses
            if (payload.bgUrl !== undefined) {
                payload.bgUrl = imageUrl;
            } else if (payload.imageUrl !== undefined) {
                payload.imageUrl = imageUrl;
            } else if (payload.image_url !== undefined) {
                payload.image_url = imageUrl;
            } else if (payload.image !== undefined) {
                payload.image = imageUrl;
            } else {
                // Failsafe if no image key exists at all
                payload.bgUrl = imageUrl;
            }

            setEditPayload(JSON.stringify(payload, null, 2));
        } catch (e) {
            alert("Invalid JSON in base metadata tab. Fix syntax before updating image.");
        }
    };

    return (
        <div className="p-6 md:p-12 min-h-screen bg-zinc-950 text-white relative">
            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-8 gap-6">
                <h1 className="text-3xl font-bold tracking-wide">Content Library</h1>

                <div className="flex flex-col md:flex-row gap-4 w-full xl:w-auto">
                    <div className="flex bg-zinc-900 rounded-lg p-1 border border-zinc-800 shrink-0">
                        {['pending', 'approved', 'all'].map(f => (
                            <button
                                key={f}
                                onClick={() => { setStatusFilter(f); setPage(1); }}
                                className={`px-4 py-2 rounded-md text-sm font-medium capitalize transition-colors ${statusFilter === f ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}
                            >
                                {f}
                            </button>
                        ))}
                    </div>

                    <div className="flex flex-wrap bg-zinc-900 rounded-lg p-1 border border-zinc-800 gap-1 shrink-0">
                        {cardTypes.map(type => (
                            <button
                                key={type}
                                onClick={() => { setTypeFilter(type); setPage(1); }}
                                className={`px-3 py-2 rounded-md text-xs font-bold tracking-wider transition-colors ${typeFilter === type ? 'bg-sky-900/50 text-sky-400' : 'text-zinc-500 hover:text-zinc-300'}`}
                            >
                                {type}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="text-zinc-400">Loading records...</div>
            ) : (
                <>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                        {queue.map((card) => (
                            <ReviewCard
                                key={card.id}
                                card={card}
                                onApprove={() => approveCard(card.id)}
                                onDelete={() => inactivateCard(card.id)}
                                onEdit={() => openEditModal(card)}
                            />
                        ))}
                    </div>

                    {totalPages > 1 && (
                        <div className="flex items-center justify-between mt-8 pt-4 border-t border-zinc-800">
                            <span className="text-zinc-400 text-sm">
                                Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, totalCount)} of {totalCount}
                            </span>
                            <div className="flex gap-2">
                                <button
                                    disabled={page === 1}
                                    onClick={() => setPage(p => p - 1)}
                                    className="p-2 bg-zinc-900 rounded-lg border border-zinc-800 disabled:opacity-50 hover:bg-zinc-800 transition-colors"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <button
                                    disabled={page === totalPages}
                                    onClick={() => setPage(p => p + 1)}
                                    className="p-2 bg-zinc-900 rounded-lg border border-zinc-800 disabled:opacity-50 hover:bg-zinc-800 transition-colors"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* Tabbed Edit Modal */}
            {editingCard && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4 md:p-8">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-xl w-full max-w-5xl flex flex-col h-[90vh]">

                        {/* Header & Tabs */}
                        <div className="flex flex-col border-b border-zinc-800">
                            <div className="flex justify-between items-center p-6 pb-2">
                                <h3 className="font-bold text-xl text-sky-400">Edit Payload: {editingCard.card_type}</h3>
                                <button onClick={() => setEditingCard(null)} className="text-zinc-400 hover:text-white transition-colors">
                                    <X size={28} />
                                </button>
                            </div>
                            <div className="flex gap-6 px-6 pt-2">
                                <button
                                    onClick={() => setActiveTab('json')}
                                    className={`flex items-center gap-2 pb-3 font-semibold text-sm border-b-2 transition-all ${activeTab === 'json' ? 'border-sky-500 text-sky-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}
                                >
                                    <Code size={16} /> Base Metadata
                                </button>
                                <button
                                    onClick={() => setActiveTab('deepdive')}
                                    className={`flex items-center gap-2 pb-3 font-semibold text-sm border-b-2 transition-all ${activeTab === 'deepdive' ? 'border-sky-500 text-sky-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}
                                >
                                    <FileText size={16} /> Deep Dive
                                </button>
                                <button
                                    onClick={() => setActiveTab('image')}
                                    className={`flex items-center gap-2 pb-3 font-semibold text-sm border-b-2 transition-all ${activeTab === 'image' ? 'border-sky-500 text-sky-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}
                                >
                                    <ImageIcon size={16} /> Associated Image
                                </button>
                            </div>
                        </div>

                        {/* Editor Panes */}
                        <div className="p-6 flex-grow overflow-hidden flex flex-col bg-zinc-950/50">
                            {activeTab === 'json' && (
                                <div className="h-full flex flex-col">
                                    <label className="text-xs text-zinc-400 mb-3 uppercase tracking-wider font-semibold">Raw JSON (Excludes Deep Dive)</label>
                                    <textarea
                                        value={editPayload}
                                        onChange={(e) => setEditPayload(e.target.value)}
                                        className="w-full flex-grow bg-zinc-950 border border-zinc-800 rounded-lg p-6 font-mono text-base text-sky-300 focus:outline-none focus:border-sky-500 resize-none shadow-inner"
                                    />
                                </div>
                            )}

                            {activeTab === 'deepdive' && (
                                <div className="h-full flex flex-col">
                                    <label className="text-xs text-zinc-400 mb-3 uppercase tracking-wider font-semibold">Article Content (Plain Text / Markdown)</label>
                                    <textarea
                                        value={deepDiveText}
                                        onChange={(e) => setDeepDiveText(e.target.value)}
                                        placeholder="Paste article content here. Newlines are safe."
                                        className="w-full flex-grow bg-zinc-950 border border-zinc-800 rounded-lg p-6 font-sans text-base text-zinc-300 focus:outline-none focus:border-sky-500 resize-none leading-relaxed shadow-inner whitespace-pre-wrap"
                                    />
                                </div>
                            )}

                            {activeTab === 'image' && (
                                <div className="h-full flex flex-col gap-4 overflow-y-auto pr-2 custom-scrollbar">
                                    <div className="flex gap-2 shrink-0">
                                        <input
                                            type="text"
                                            value={imageSearchTerm}
                                            onChange={(e) => setImageSearchTerm(e.target.value)}
                                            onKeyDown={(e) => e.key === 'Enter' && searchPexels()}
                                            placeholder="Search Pexels for a better image..."
                                            className="flex-grow bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-3 text-zinc-300 focus:outline-none focus:border-sky-500 shadow-inner"
                                        />
                                        <button
                                            onClick={searchPexels}
                                            disabled={isSearchingImage}
                                            className="px-6 bg-sky-600 hover:bg-sky-500 disabled:bg-zinc-800 text-white rounded-lg font-bold flex items-center gap-2 transition-colors"
                                        >
                                            {isSearchingImage ? <Loader2 size={20} className="animate-spin" /> : <Search size={20} />}
                                            Search
                                        </button>
                                    </div>

                                    {/* Search Results Grid */}
                                    {imageSearchResults.length > 0 && (
                                        <div className="shrink-0 p-4 bg-zinc-950 rounded-lg border border-zinc-800 shadow-inner">
                                            <h4 className="text-xs text-zinc-500 mb-3 uppercase tracking-wider font-semibold">Select Replacement</h4>
                                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                                {imageSearchResults.map(photo => (
                                                    <button
                                                        key={photo.id}
                                                        onClick={() => selectNewImage(photo.src.large2x)}
                                                        className="relative group aspect-video overflow-hidden rounded-md border-2 border-transparent hover:border-sky-500 transition-colors focus:outline-none"
                                                    >
                                                        <img src={photo.src.medium} alt={photo.alt} className="w-full h-full object-cover" />
                                                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                                            <span className="text-white text-xs font-bold bg-sky-600 px-2 py-1 rounded">Use Image</span>
                                                        </div>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Current Active Image Display */}
                                    <div className="flex-grow flex flex-col items-center justify-center border border-zinc-800 rounded-lg bg-zinc-950 p-6 shadow-inner overflow-hidden min-h-[300px]">
                                        <h4 className="text-xs text-zinc-500 mb-4 uppercase tracking-wider font-semibold self-start">Current Active Payload Image</h4>
                                        {getImageUrl() ? (
                                            <div className="relative max-h-full flex flex-col items-center gap-4">
                                                <img
                                                    src={getImageUrl()}
                                                    alt="Card visual"
                                                    className="max-h-[40vh] w-auto rounded-lg object-contain shadow-2xl border border-zinc-800"
                                                />
                                                <div className="text-xs font-mono text-zinc-500 break-all max-w-2xl text-center px-4">
                                                    {getImageUrl()}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex flex-col items-center gap-3 text-zinc-600">
                                                <ImageIcon size={48} className="opacity-30" />
                                                <p>No image URL found in this payload.</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Actions */}
                        <div className="p-6 border-t border-zinc-800 flex justify-end gap-4 bg-zinc-900/50 rounded-b-xl shrink-0">
                            <button
                                onClick={() => setEditingCard(null)}
                                className="px-6 py-3 rounded-lg font-bold text-zinc-300 hover:bg-zinc-800 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={saveEdit}
                                className="px-6 py-3 rounded-lg font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shadow-lg"
                            >
                                Save Changes
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}