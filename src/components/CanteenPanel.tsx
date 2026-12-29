"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Search, Trash2, UtensilsCrossed } from "lucide-react";
import type { CanteenDefinition, CanteenMenuItem, UserProfile } from "@/types/campus";

interface CanteenPanelProps {
  profile: UserProfile;
}

export default function CanteenPanel({ profile }: CanteenPanelProps) {
  const [canteens, setCanteens] = useState<CanteenDefinition[]>([]);
  const [items, setItems] = useState<CanteenMenuItem[]>([]);
  const [search, setSearch] = useState("");
  const [itemName, setItemName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Meals");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadMenu = useCallback(async () => {
    const res = await fetch(`/api/canteen?collegeId=${encodeURIComponent(profile.collegeId)}`);
    const data = await res.json();
    setCanteens(data.canteens || []);
    setItems(data.items || []);
  }, [profile.collegeId]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const numPrice = Number(price);
    if (!itemName.trim() || !Number.isFinite(numPrice) || numPrice <= 0) {
      setFeedback("Enter valid item name and price > 0.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/canteen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId || undefined,
          itemName: itemName.trim(),
          price: numPrice,
          category,
          available: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || "Could not save item.");
      } else {
        setItemName("");
        setPrice("");
        setEditingId(null);
        setFeedback("Menu updated! Voice queries now reflect this price.");
        await loadMenu();
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(id: string) {
    const res = await fetch(`/api/canteen?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadMenu();
    }
  }

  const isCanteenOwner = profile.role === "canteen" && Boolean(profile.canteenId);
  const filtered = items.filter((item) =>
    search.trim()
      ? item.itemName.toLowerCase().includes(search.trim().toLowerCase()) ||
        item.canteenName.toLowerCase().includes(search.trim().toLowerCase())
      : true
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {isCanteenOwner && (
        <form className="cm-card-sm" onSubmit={saveItem}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
            <UtensilsCrossed size={16} style={{ color: "var(--teal)" }} />
            <strong style={{ fontSize: "0.92rem" }}>
              {editingId ? "Edit Item" : "Add / Update Menu Item"} — {profile.canteenName}
            </strong>
          </div>
          <div className="cm-canteen-form-grid">
            <input
              className="cm-input"
              style={{ height: "38px", fontSize: "0.84rem" }}
              placeholder="Item name (e.g. Chicken Biryani)"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
            />
            <input
              className="cm-input mono"
              style={{ height: "38px", fontSize: "0.84rem" }}
              type="number"
              min="1"
              placeholder="₹ Price"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
            <select
              className="cm-select"
              style={{ height: "38px", fontSize: "0.82rem" }}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="Meals">Meals</option>
              <option value="Tiffin">Tiffin</option>
              <option value="Fast Food">Fast Food</option>
              <option value="Snacks">Snacks</option>
              <option value="Beverages">Beverages</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="cm-btn cm-btn-primary"
              style={{ height: "38px" }}
            >
              <Plus size={15} /> {editingId ? "Update" : "Save"}
            </button>
          </div>
          {feedback && (
            <p style={{ fontSize: "0.78rem", color: "var(--teal)", marginTop: "0.45rem" }}>
              {feedback}
            </p>
          )}
        </form>
      )}

      {/* Search Bar */}
      <div style={{ position: "relative" }}>
        <Search
          size={14}
          style={{
            position: "absolute",
            left: "0.75rem",
            top: "50%",
            transform: "translateY(-50%)",
            color: "var(--text-muted)",
          }}
        />
        <input
          className="cm-input"
          style={{ height: "38px", paddingLeft: "2.1rem", fontSize: "0.84rem" }}
          placeholder="Search menu across both canteens (e.g. biryani, dosa, chai)…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Dual Canteen Columns */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "0.85rem",
        }}
      >
        {canteens.map((c) => {
          const cItems = filtered.filter((i) => i.canteenId === c.id);
          const isMine = isCanteenOwner && profile.canteenId === c.id;
          return (
            <div
              key={c.id}
              className="cm-card-sm"
              style={{ borderColor: isMine ? "var(--teal)" : undefined }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "0.65rem",
                }}
              >
                <div>
                  <strong style={{ fontSize: "0.9rem" }}>{c.name}</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{c.teName}</div>
                </div>
                {isMine && <span className="cm-pill teal">Your Canteen</span>}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {cItems.length === 0 ? (
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    No matching items.
                  </div>
                ) : (
                  cItems.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "0.45rem 0.6rem",
                        borderRadius: "8px",
                        background: "var(--bg)",
                        gap: "0.5rem",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700 }}>{item.itemName}</div>
                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                          {item.category}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <span className="cm-pill warn mono">₹{item.price}</span>
                        {isMine && (
                          <>
                            <button
                              type="button"
                              className="cm-btn"
                              style={{ height: "26px", padding: "0 0.45rem", fontSize: "0.7rem" }}
                              onClick={() => {
                                setEditingId(item.id);
                                setItemName(item.itemName);
                                setPrice(String(item.price));
                                setCategory(item.category || "Meals");
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="cm-btn cm-btn-danger"
                              style={{ height: "26px", padding: "0 0.4rem" }}
                              onClick={() => deleteItem(item.id)}
                              title="Delete item"
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
